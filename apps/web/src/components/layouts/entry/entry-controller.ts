import type { EntryMotor, MotorHost, MotorValues } from './entry-motor.ts'
import { createEntryMotor } from './entry-motor.ts'
import type { EntryArtShown } from './entry-scene.ts'
import { artValues, framing } from './entry-values.ts'

/** How long after a key the art still counts as moving: longer than the pause between two keys. */
const TYPING_AWAKE = 1200

function clamp(value: number) {
  return Math.min(1, Math.max(0, value))
}

export type EntryController = Readonly<{
  show: (shown: EntryArtShown) => void
  redraw: () => void
  destroy: () => void
}>

/** Where the pointer or the finger is, in the area the art is drawn in. */
type At = Readonly<{ x: number; y: number; width: number; height: number }>

/** How each scene answers a pointer: the light follows it, or the pieces and the slit react. */
function answerTo(shown: EntryArtShown, at: At): Partial<MotorValues> {
  const frame = framing(shown.scene, at.width, at.height)
  const values = artValues(shown.scene, shown.state)
  const px = (at.x / at.width) * 2 - 1
  const py = 1 - (at.y / at.height) * 2
  if (shown.scene === 'mark') {
    const dx = (at.x - frame.x) / frame.scale
    const dy = (at.y - frame.y) / frame.scale
    const near = clamp(1 - Math.hypot(dx, dy) / 40)
    const wind = near > 0 ? 0.45 + near * 0.55 : 0
    const breath = clamp(0.5 - dy / 26 - dx / 60)
    return { px, py, wind, breath, glow: values.glow + near * 0.25 }
  }
  if (shown.scene === 'invite') {
    const near = clamp(1 - Math.hypot(at.x - frame.x, at.y - frame.y) / (at.width * 0.6))
    return { px, py, gap: values.gap - near * 1.1, glow: values.glow + near * 0.45 }
  }
  const near = clamp(1 - Math.hypot(at.width - at.x, at.y) / Math.hypot(at.width, at.height))
  return { px, py, gap: values.gap + near * 0.3, glow: values.glow + near * 0.9 }
}

/** What typing does: a breath of light, and on an invitation the two pieces come closer. */
function answerToTyping(
  shown: EntryArtShown,
  field: HTMLInputElement,
  fields: Iterable<HTMLInputElement>,
): Partial<MotorValues> {
  // Typing again takes the refusal's look away.
  const values = artValues(shown.scene, shown.state === 'error' ? 'base' : shown.state)
  if (shown.scene !== 'invite') {
    return { ...values, wind: 0.8, breath: (field.value.length % 12) / 12 }
  }
  const filled = [...fields].filter(
    (input) => input.value.length >= (input.autocomplete === 'new-password' ? 8 : 1),
  ).length
  return { gap: values.gap - filled * 0.4, glow: values.glow + filled * 0.1 }
}

/** One screen's art: how it enters, changes and keeps moving while work runs. */
class Screen {
  shown: EntryArtShown | null = null
  private readonly timers = new Set<ReturnType<typeof setTimeout>>()

  readonly motor: EntryMotor

  constructor(motor: EntryMotor) {
    this.motor = motor
  }

  show(next: EntryArtShown): void {
    const before = this.shown
    this.shown = next
    this.stop()
    this.motor.setStill(next.still)
    if (next.still) {
      this.motor.jump({ ...artValues(next.scene, next.state), wind: 0, px: 0, py: 0 })
    } else if (before?.scene !== next.scene) this.enter(next)
    else this.rest()
    if (next.state === 'work' && !next.still) this.work(0)
  }

  rest(): void {
    const shown = this.shown
    if (!shown) return
    this.motor.to({ ...artValues(shown.scene, shown.state), px: 0, py: 0, wind: 0 }, 900)
  }

  /** The screen that may answer the person now: none while still, dead or at work. */
  answering(): EntryArtShown | null {
    const shown = this.shown
    return shown && !shown.still && shown.state !== 'off' && shown.state !== 'work' ? shown : null
  }

  stop(): void {
    for (const timer of this.timers) clearTimeout(timer)
    this.timers.clear()
  }

  private later(ms: number, run: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer)
      run()
    }, ms)
    this.timers.add(timer)
  }

  private enter(shown: EntryArtShown): void {
    const values = artValues(shown.scene, shown.state)
    if (shown.scene === 'mark' && shown.state === 'base') {
      this.motor.jump({ gap: 2.7, glow: 0, wind: 0, breath: 0 })
      this.motor.to(values, 1200)
      this.later(260, () => this.motor.to({ wind: 1, breath: 1.25 }))
      this.later(1500, () => this.motor.to({ wind: 0 }))
      return
    }
    const invite = shown.scene === 'invite'
    const apart = shown.state === 'off' ? 2.6 : 3.6
    this.motor.jump({ gap: invite ? apart : values.gap, glow: invite ? 0.1 : 0, wind: 0 })
    this.motor.to(values, invite ? 900 : 700)
  }

  // Work in progress is the one thing that keeps moving: the breath runs along the light.
  private work(step: number): void {
    this.motor.to({ wind: 1.15, breath: step % 2 ? -0.1 : 1.1 })
    this.later(900, () => this.work(step + 1))
  }
}

function fieldOf(stage: HTMLElement, event: Event): HTMLInputElement | null {
  const target = event.target
  return target instanceof HTMLInputElement && stage.contains(target) ? target : null
}

function listenToPointer(screen: Screen, stage: HTMLElement, signal: AbortSignal): void {
  const options = { passive: true, signal }
  function point(event: PointerEvent) {
    const shown = screen.answering()
    if (!shown) return
    const size = { width: stage.clientWidth, height: window.innerHeight }
    screen.motor.to(answerTo(shown, { x: event.clientX, y: event.clientY, ...size }))
  }
  function release(event: PointerEvent) {
    // A mouse button coming up is not the pointer leaving.
    const stays = event.type === 'pointerup' && event.pointerType !== 'touch'
    if (!stays && screen.answering()) screen.rest()
  }
  window.addEventListener('pointerdown', point, options)
  window.addEventListener('pointermove', point, options)
  window.addEventListener('pointerup', release, options)
  window.addEventListener('pointercancel', release, options)
  document.documentElement.addEventListener('pointerleave', release, options)
}

function listenToFields(screen: Screen, stage: HTMLElement, signal: AbortSignal): void {
  const options = { passive: true, signal }
  function typed(event: Event) {
    const field = fieldOf(stage, event)
    const shown = screen.shown
    if (!field || !shown || shown.still) return
    screen.motor.to(answerToTyping(shown, field, stage.querySelectorAll('input')), TYPING_AWAKE)
  }
  function focused(event: Event) {
    const field = fieldOf(stage, event)
    if (!field || !screen.answering()) return
    const breath = field.autocomplete.endsWith('password') ? 0.5 : 0.14
    screen.motor.to({ wind: 0.85, breath }, 400)
  }
  function blurred(event: Event) {
    if (fieldOf(stage, event) && screen.answering()) screen.motor.to({ wind: 0 })
  }
  stage.addEventListener('input', typed, options)
  stage.addEventListener('focusin', focused, options)
  stage.addEventListener('focusout', blurred, options)
}

/**
 * How one screen's art enters, changes and answers the person: the pointer, a finger and what is
 * typed. It only names targets for the springs, so nothing here holds a keystroke.
 */
export async function createEntryController(
  canvas: HTMLCanvasElement,
  stage: HTMLElement,
  host: Omit<MotorHost, 'frame'>,
): Promise<EntryController | null> {
  let screen: Screen | null = null
  const motor = await createEntryMotor(canvas, {
    ...host,
    frame: (width, height) => framing(screen?.shown?.scene ?? 'support', width, height),
  })
  if (!motor) return null
  const made = new Screen(motor)
  screen = made
  const listeners = new AbortController()
  listenToPointer(made, stage, listeners.signal)
  listenToFields(made, stage, listeners.signal)
  return {
    show: (next) => made.show(next),
    redraw: () => motor.redraw(),
    destroy() {
      made.stop()
      listeners.abort()
      motor.destroy()
    },
  }
}
