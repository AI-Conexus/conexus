// The browser tests read the built screens. Built once for a whole run: `test:browser` and
// `test:sweep` name this file as `node --test`'s global setup, which runs before the test files and
// hands them the folder in the environment. A file run by itself builds its own (layout-harness.ts).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'

/** The pages built for the tests: the screens and the pieces' page. */
const BUILT = ['index', 'pieces']
/** Set for the test files of a run whose global setup built the screens. */
export const BUILT_FOLDER = 'CONEXUS_WEB_BUILT'

export async function buildScreens(root: string): Promise<string> {
  const outDir = mkdtempSync(join(tmpdir(), 'conexus-web-layout-'))
  await build({
    root,
    logLevel: 'silent',
    build: {
      outDir,
      rolldownOptions: {
        input: Object.fromEntries(BUILT.map((name) => [name, join(root, `${name}.html`)])),
      },
    },
  })
  return outDir
}

export async function globalSetup(): Promise<void> {
  // biome-ignore lint/style/noProcessEnv: how a test run's global setup hands its test files the build, not the app's configuration
  process.env[BUILT_FOLDER] = await buildScreens(import.meta.dirname)
}

export function globalTeardown(): void {
  // biome-ignore lint/style/noProcessEnv: how a test run's global setup hands its test files the build, not the app's configuration
  const folder = process.env[BUILT_FOLDER]
  if (folder !== undefined) rmSync(folder, { recursive: true, force: true })
}
