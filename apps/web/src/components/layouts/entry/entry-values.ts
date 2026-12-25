import type { EntryScene, EntryState } from './entry-scene.ts'

/** How far apart the two blocks stand (`gap`) and how strong the light between them is (`glow`). */
export type ArtValues = Readonly<{ gap: number; glow: number }>

const MARK = {
  base: { gap: 0, glow: 1 },
  error: { gap: 0.95, glow: 0.42 },
  ok: { gap: -0.35, glow: 2.1 },
  off: { gap: 0.95, glow: 0.02 },
}
const INVITE = {
  base: { gap: 2.6, glow: 0.6 },
  near: { gap: 1.1, glow: 0.9 },
  joined: { gap: -0.2, glow: 1.5 },
  ok: { gap: -0.35, glow: 2.1 },
  off: { gap: 3.8, glow: 0.02 },
}
const SUPPORT = {
  base: { gap: -1, glow: 0.8 },
  ok: { gap: -0.7, glow: 1.7 },
  off: { gap: -1.35, glow: 0.02 },
}

const VALUES: Record<EntryScene, Partial<Record<EntryState, ArtValues>> & { base: ArtValues }> = {
  mark: MARK,
  invite: INVITE,
  support: SUPPORT,
}

export function artValues(scene: EntryScene, state: EntryState): ArtValues {
  return VALUES[scene][state] ?? VALUES[scene].base
}

/** Where the camera stands for each scene, by the size of the area it is drawn in. */
export type Framing = Readonly<{
  x: number
  y: number
  scale: number
  elevation: number
  azimuth: number
}>

export const WIDE = 1200
const TABLET = 768

export function framing(scene: EntryScene, width: number, height: number): Framing {
  const wide = width >= WIDE
  switch (scene) {
    case 'mark':
      return wide
        ? {
            x: width * 0.678,
            y: height * 0.5,
            scale: Math.min(width * 0.0176, height * 0.0292),
            elevation: 0.96,
            azimuth: -0.56,
          }
        : {
            x: width * 0.5,
            y: Math.min(height * 0.205, 165),
            scale: Math.min(width * 0.0268, 10.8),
            elevation: 0.98,
            azimuth: -0.56,
          }
    case 'invite':
      return wide
        ? {
            x: width * 0.3,
            y: height * 0.51,
            scale: Math.min(width * 0.0162, height * 0.027),
            elevation: 0.72,
            azimuth: 0.62,
          }
        : {
            x: width * 0.5,
            y: 104,
            scale: Math.min(width * 0.015, 6.6),
            elevation: 0.72,
            azimuth: 0.62,
          }
    case 'support': {
      const tilt = { elevation: 1.3, azimuth: 0.5 }
      if (wide) {
        return {
          x: width * 0.5 + Math.max(width * 0.71, 872),
          y: height * 0.03,
          scale: Math.min(width * 0.033, 52),
          ...tilt,
        }
      }
      return width >= TABLET
        ? { x: width, y: -20, scale: 22, ...tilt }
        : { x: width * 0.93, y: -14, scale: 14.5, ...tilt }
    }
  }
}

/** The ready picture of a state, for a machine with no video card: `<state>-<width>-<theme>`. */
export function readyPicture(
  scene: EntryScene,
  state: EntryState,
  width: number,
  theme: 'light' | 'dark',
): string {
  const of: Record<EntryScene, string> = {
    mark: 'e',
    invite: state === 'off' ? 'c-fim' : state === 'joined' || state === 'ok' ? 'c-junta' : 'c',
    support: state === 'off' ? 'a-fim' : 'a',
  }
  const size = width >= WIDE ? 1366 : width >= TABLET ? 820 : 390
  return `${of[scene]}-${size}-${theme}`
}
