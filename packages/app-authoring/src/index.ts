import { fileURLToPath } from 'node:url'

/** The starter app (decision 0055): a new app begins as a copy of these files and is edited from there. */
export const starterDir = fileURLToPath(new URL('../starter', import.meta.url))
