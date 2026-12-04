// Defect: a script or a workflow still speaks npm to pnpm, a required check loses its job's name, or
// a job installs what it does not run.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'

const ROOT = resolve(import.meta.dirname, '..')

test('nenhum `pnpm run` passa `--` adiante: o pnpm o entrega ao script como argumento', () => {
  const manifests = globSync(['package.json', 'apps/**/package.json', 'packages/*/package.json'], {
    cwd: ROOT,
    exclude: ['**/node_modules/**'],
  })
  const scripts = manifests.flatMap((file) => {
    const manifest = JSON.parse(readFileSync(resolve(ROOT, file), 'utf8'))
    return Object.values(manifest.scripts ?? {}).map((script) => `${file}: ${script}`)
  })
  const steps = globSync('.github/**/*.yml', { cwd: ROOT }).flatMap((file) =>
    readFileSync(resolve(ROOT, file), 'utf8')
      .split('\n')
      .map((line) => `${file}: ${line}`),
  )
  const passed = [...scripts, ...steps].filter((line) => /\bpnpm\b[^\n]*\brun \S+ -- /.test(line))
  assert.deepEqual(passed, [])
})
