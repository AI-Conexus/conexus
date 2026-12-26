import { createContext, useContext, useLayoutEffect } from 'react'

/** One object seen from three distances: the whole mark, its two pieces apart, a slit of its light. */
export type EntryScene = 'mark' | 'invite' | 'support'

/** What the art shows of the screen's state; the words on the screen always say the same. */
export type EntryState = 'base' | 'near' | 'joined' | 'ok' | 'error' | 'work' | 'off'

export type EntryArtShown = Readonly<{
  scene: EntryScene
  state: EntryState
  /** The art is drawn once and does not move or answer. */
  still: boolean
}>

export const EntryArtContext = createContext<((shown: EntryArtShown) => void) | null>(null)

/** A screen of the entry layout names its art; outside that layout this does nothing. */
export function useEntryArt(scene: EntryScene, state: EntryState = 'base', still = false): void {
  const show = useContext(EntryArtContext)
  useLayoutEffect(() => {
    show?.({ scene, state, still })
  }, [show, scene, state, still])
}

/** Whether the caller is drawn inside the entry layout, which owns `main` and the wordmark. */
export function useInEntry(): boolean {
  return useContext(EntryArtContext) !== null
}

/** `useEntryArt` for a screen that draws the layout itself and so sits outside its context. */
export function EntryArtOf(props: Readonly<{ scene: EntryScene; state?: EntryState }>): null {
  useEntryArt(props.scene, props.state)
  return null
}
