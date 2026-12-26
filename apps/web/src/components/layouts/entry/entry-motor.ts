import { FRAGMENT, VERTEX } from './entry-shader.ts'
import type { Framing } from './entry-values.ts'

/** `px` and `py` are the pointer, `wind` and `breath` the strength and place of a breath of light. */
export type MotorValues = {
  px: number
  py: number
  wind: number
  gap: number
  glow: number
  breath: number
}

// A critically damped spring per quantity: the stiffer, the quicker it settles.
const STIFFNESS: MotorValues = { px: 26, py: 26, gap: 60, glow: 22, wind: 5, breath: 12 }
const KEYS = ['px', 'py', 'wind', 'gap', 'glow', 'breath'] as const
// Frames added with a sub-pixel offset once everything rests, so the still picture is smooth.
const SAMPLES = 16
// While something moves each frame has about a third of the pixels, so a key never waits long for
// the card; the full size comes once the picture is at rest.
const MOVING = 0.6
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i
const REST: MotorValues = { px: 0, py: 0, wind: 0, gap: 0, glow: 1, breath: 0 }

export type MotorHost = Readonly<{
  frame: (width: number, height: number) => Framing
  ground: () => { color: readonly [number, number, number]; dark: boolean }
  /** The first finished picture is on the canvas. */
  onPicture: () => void
  /** The card cannot keep up, or was lost: the art freezes where it is. */
  onGiveUp: () => void
}>

export type EntryMotor = Readonly<{
  /** Move to these values on the springs, keeping the loop awake for `ms`. */
  to: (target: Partial<MotorValues>, ms?: number) => void
  /** Take these values at once, with no movement. */
  jump: (values: Partial<MotorValues>) => void
  setStill: (still: boolean) => void
  redraw: () => void
  destroy: () => void
}>

async function program(gl: WebGL2RenderingContext): Promise<WebGLProgram | null> {
  const made = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(made, shader)
  }
  gl.linkProgram(made)
  // The driver compiles beside the page where it can, so typing is never held for the shader.
  const parallel = gl.getExtension('KHR_parallel_shader_compile')
  if (parallel) {
    while (!gl.getProgramParameter(made, parallel.COMPLETION_STATUS_KHR)) {
      if (gl.isContextLost()) return null
      await new Promise((resolve) => setTimeout(resolve, 16))
    }
  }
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) return null
  // Called through `call`, since the name alone reads as a React hook to the linter.
  gl.useProgram.call(gl, made)
  return made
}

/** Draws one picture of the art from the values it is given. */
function painter(
  gl: WebGL2RenderingContext,
  made: WebGLProgram,
  canvas: HTMLCanvasElement,
  host: MotorHost,
) {
  const uniforms = new Map<string, WebGLUniformLocation | null>()
  function at(name: string) {
    if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(made, name))
    return uniforms.get(name) ?? null
  }
  function size(dpr: number) {
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr))
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr))
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    gl.viewport(0, 0, width, height)
  }
  // Sample 0 is a frame in movement; from 2 on, each one is averaged into those before it.
  function blend(sample: number) {
    if (sample <= 1) return gl.disable(gl.BLEND)
    gl.enable(gl.BLEND)
    gl.blendColor(0, 0, 0, 1 / sample)
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA)
  }
  function scene(value: MotorValues, dpr: number) {
    const frame = host.frame(canvas.clientWidth, canvas.clientHeight)
    const ground = host.ground()
    const [r, g, b] = ground.color
    gl.uniform2f(at('C'), frame.x * dpr, frame.y * dpr)
    gl.uniform1f(at('S'), frame.scale * dpr)
    gl.uniform1f(at('EL'), frame.elevation)
    gl.uniform1f(at('AZ'), frame.azimuth)
    gl.uniform2f(at('AL'), 0, 0)
    gl.uniform2f(at('P'), value.px, value.py)
    gl.uniform1f(at('G'), value.gap)
    gl.uniform1f(at('L'), value.glow)
    gl.uniform1f(at('F'), value.wind)
    gl.uniform1f(at('K'), value.breath)
    gl.uniform1f(at('T'), ground.dark ? 1 : 0)
    gl.uniform3f(at('BG'), (r / 255) ** 2.2, (g / 255) ** 2.2, (b / 255) ** 2.2)
  }
  return function draw(value: MotorValues, sample: number, resolution: number) {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5) * resolution
    size(dpr)
    blend(sample)
    gl.uniform2f(at('R'), canvas.width, canvas.height)
    gl.uniform2f(
      at('J'),
      sample ? ((sample * 0.754877) % 1) - 0.5 : 0,
      sample ? ((sample * 0.56984) % 1) - 0.5 : 0,
    )
    scene(value, dpr)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
}

/** The springs and the loop: it runs while something moves and sleeps when the picture is done. */
class Loop implements EntryMotor {
  private readonly value: MotorValues = { ...REST }
  private readonly target: MotorValues = { ...REST }
  private readonly speed: MotorValues = { ...REST, glow: 0 }
  private awakeUntil = 0
  private samples = 0
  private last = 0
  private request = 0
  private resolution = 1
  private slow = 0
  private frozen = false
  private still = false
  private readonly lost = (event: Event) => {
    event.preventDefault()
    this.giveUp()
  }

  private readonly canvas: HTMLCanvasElement
  private readonly host: MotorHost
  private readonly draw: ReturnType<typeof painter>

  constructor(canvas: HTMLCanvasElement, host: MotorHost, draw: ReturnType<typeof painter>) {
    this.canvas = canvas
    this.host = host
    this.draw = draw
    canvas.addEventListener('webglcontextlost', this.lost)
  }

  to(next: Partial<MotorValues>, ms = 0): void {
    Object.assign(this.target, next)
    if (this.still) this.settle()
    else this.wake(ms)
  }

  jump(next: Partial<MotorValues>): void {
    Object.assign(this.target, next)
    Object.assign(this.value, next)
    this.wake()
  }

  setStill(still: boolean): void {
    this.still = still
    if (still) this.settle()
  }

  redraw(): void {
    this.wake()
  }

  destroy(): void {
    this.frozen = true
    cancelAnimationFrame(this.request)
    this.canvas.removeEventListener('webglcontextlost', this.lost)
    // No `loseContext`: with a frame queued it freezes the page.
    this.canvas.width = 1
    this.canvas.height = 1
  }

  private wake(ms = 0): void {
    if (this.frozen) return
    this.awakeUntil = Math.max(this.awakeUntil, performance.now() + ms)
    this.samples = 0
    if (!this.request) this.request = requestAnimationFrame(this.step)
  }

  private settle(): void {
    Object.assign(this.value, this.target)
    for (const key of KEYS) this.speed[key] = 0
    this.awakeUntil = 0
    this.wake()
  }

  private giveUp(): void {
    this.frozen = true
    this.host.onGiveUp()
  }

  /** A card that cannot keep up draws smaller, and then stops. */
  private keepsUp(elapsed: number): boolean {
    this.slow = elapsed > 0.04 ? this.slow + 1 : Math.max(0, this.slow - 1)
    if (this.slow <= 5) return true
    this.slow = 0
    if (this.resolution > 0.5) {
      this.resolution *= 0.72
      return true
    }
    Object.assign(this.value, this.target)
    this.draw(this.value, 1, this.resolution)
    this.host.onPicture()
    this.giveUp()
    return false
  }

  private advance(dt: number): boolean {
    let moving = false
    for (const key of KEYS) {
      const distance = this.target[key] - this.value[key]
      const pull = distance * STIFFNESS[key] - this.speed[key] * 2 * Math.sqrt(STIFFNESS[key])
      this.speed[key] += pull * dt
      this.value[key] += this.speed[key] * dt
      if (Math.abs(distance) > 0.002 || Math.abs(this.speed[key]) > 0.004) moving = true
    }
    return moving
  }

  private readonly step = (now: number): void => {
    this.request = 0
    if (this.frozen) return
    const elapsed = (now - (this.last || now - 16)) / 1000
    if (this.last && this.samples === 0 && !this.keepsUp(elapsed)) return
    this.last = now
    const moving = this.advance(Math.min(0.05, elapsed)) || now < this.awakeUntil
    this.samples = moving && !this.still ? 0 : this.samples + 1
    const size = this.samples ? this.resolution : this.resolution * MOVING
    this.draw(this.value, this.samples, size)
    // Shown from the first frame, so the entrance is seen.
    this.host.onPicture()
    if (this.samples >= SAMPLES) {
      // Asleep: nothing runs until something asks for a new picture.
      this.last = 0
      return
    }
    this.request = requestAnimationFrame(this.step)
  }
}

/** The art on the canvas, or null where there is no video card to draw it. */
export async function createEntryMotor(
  canvas: HTMLCanvasElement,
  host: MotorHost,
): Promise<EntryMotor | null> {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power',
    failIfMajorPerformanceCaveat: true,
  })
  if (!gl) return null
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  if (SOFTWARE.test(renderer)) return null
  const made = await program(gl)
  return made && new Loop(canvas, host, painter(gl, made, canvas, host))
}
