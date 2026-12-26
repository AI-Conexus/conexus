import type { RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { EntryController } from './entry-controller.ts'
import type { EntryArtShown } from './entry-scene.ts'
import { readyPicture } from './entry-values.ts'

const PICTURES = import.meta.glob<string>('./ready/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
})

const REDUCED = '(prefers-reduced-motion: reduce)'
const DECORATIVE = ''

function follows(query: string, change: () => void) {
  const list = window.matchMedia?.(query)
  list?.addEventListener('change', change)
  return () => list?.removeEventListener('change', change)
}

function prefersReduced() {
  return window.matchMedia?.(REDUCED).matches ?? false
}

/** The stage's own colour, which the art paints its floor with: it follows the theme. */
function ground(stage: HTMLElement) {
  const [r = 241, g = 241, b = 241] = (getComputedStyle(stage).backgroundColor.match(/\d+/g) ?? [])
    .slice(0, 3)
    .map(Number)
  return { color: [r, g, b] as const, dark: r + g + b < 384 }
}

/** The stage's size and theme and the person's wish for less motion, as they change. */
function useView(stage: RefObject<HTMLElement | null>, onChange: () => void) {
  const [view, setView] = useState({ width: 0, dark: false, reduced: prefersReduced() })
  useEffect(() => {
    const element = stage.current
    if (!element) return
    function look(target: HTMLElement) {
      setView({
        width: target.clientWidth || window.innerWidth,
        dark: ground(target).dark,
        reduced: prefersReduced(),
      })
      onChange()
    }
    function changed() {
      if (element) look(element)
    }
    changed()
    const theme = new MutationObserver(changed)
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    window.addEventListener('resize', changed)
    const stops = [follows('(prefers-color-scheme: dark)', changed), follows(REDUCED, changed)]
    return () => {
      theme.disconnect()
      window.removeEventListener('resize', changed)
      for (const stop of stops) stop()
    }
  }, [stage, onChange])
  return view
}

/** Starts the art once the form is on the screen; `ready` says the picture stands in for it. */
function useArt(
  canvas: RefObject<HTMLCanvasElement | null>,
  controller: RefObject<EntryController | null>,
  stage: RefObject<HTMLElement | null>,
  onPicture: () => void,
) {
  const [mode, setMode] = useState<'starting' | 'live' | 'ready'>('starting')
  useEffect(() => {
    let left = false
    async function start(element: HTMLElement, surface: HTMLCanvasElement) {
      const { createEntryController } = await import('./entry-controller.ts')
      if (left) return
      const made = await createEntryController(surface, element, {
        ground: () => ground(element),
        onPicture,
        // A card that falls behind or is lost: the ready picture shows the state from here on.
        onGiveUp: () => setMode('ready'),
      })
      if (left) return made?.destroy()
      controller.current = made
      setMode(made ? 'live' : 'ready')
    }
    // Two steps after the first frame: the form is on the screen and typable before any of this.
    let timer: ReturnType<typeof setTimeout>
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        const element = stage.current
        const surface = canvas.current
        if (!element || !surface || !window.WebGL2RenderingContext) return setMode('ready')
        start(element, surface).catch(() => setMode('ready'))
      }, 0)
    })
    return () => {
      left = true
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      controller.current?.destroy()
      controller.current = null
    }
  }, [canvas, controller, stage, onPicture])
  return mode
}

/**
 * The art behind an entry screen. It starts after the form has painted, from its own chunk, so it
 * never delays typing. With no video card the ready picture shows; without it, the form alone.
 */
export function EntryArt(props: {
  shown: EntryArtShown | null
  stage: RefObject<HTMLElement | null>
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const controller = useRef<EntryController>(null)
  const [lit, setLit] = useState(false)
  const light = useCallback(() => setLit(true), [])
  const redraw = useCallback(() => controller.current?.redraw(), [])
  const view = useView(props.stage, redraw)
  const mode = useArt(canvas, controller, props.stage, light)
  const { shown } = props

  useEffect(() => {
    if (mode === 'live' && shown) {
      controller.current?.show({ ...shown, still: shown.still || view.reduced })
    }
  }, [mode, shown, view.reduced])

  const theme = view.dark ? 'dark' : 'light'
  const picture =
    mode === 'ready' && shown && view.width > 0
      ? PICTURES[`./ready/${readyPicture(shown.scene, shown.state, view.width, theme)}.webp`]
      : undefined

  return (
    <div data-slot="entry-art" aria-hidden="true">
      {/* A canvas that drew stays under the picture, so nothing blinks while the picture loads. */}
      {(mode !== 'ready' || lit) && <canvas ref={canvas} data-lit={lit || undefined} />}
      {picture !== undefined && (
        <img
          key={picture}
          src={picture}
          alt={DECORATIVE}
          onLoad={(event) => event.currentTarget.setAttribute('data-lit', '')}
          onError={(event) => event.currentTarget.remove()}
        />
      )}
    </div>
  )
}
