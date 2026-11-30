import { fileURLToPath } from 'node:url'

/** The starter app (decision 0055): a new app begins as a copy of these files and is edited from there. */
export const starterDir = fileURLToPath(new URL('../starter', import.meta.url))

/** The Agent Skills an agent reads from disk, one folder each (decision 0055). */
export const skillsDir = fileURLToPath(new URL('../skills', import.meta.url))
