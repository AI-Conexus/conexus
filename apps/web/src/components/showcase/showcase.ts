import { ACTIONS } from './actions.tsx'
import { CHAT } from './chat.tsx'
import { DATA } from './data.tsx'
import { FEEDBACK } from './feedback.tsx'
import { FIELDS } from './fields.tsx'
import { NAVIGATION } from './navigation.tsx'
import { OVERLAYS } from './overlays.tsx'
import { SHELL } from './shell.tsx'
import type { ShowcaseEntry } from './types.ts'

/** Every piece of components/, in the order the page shows them (C26: the one owner of the list). */
export const SHOWCASE: readonly ShowcaseEntry[] = [
  ...ACTIONS,
  ...FIELDS,
  ...NAVIGATION,
  ...SHELL,
  ...DATA,
  ...FEEDBACK,
  ...OVERLAYS,
  ...CHAT,
]
