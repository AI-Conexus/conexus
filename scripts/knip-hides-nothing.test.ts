import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'

// The repository's own knip.jsonc over a planted tree: no folder hides its dead exports (rubric R11.c).
const ROOT = join(import.meta.dirname, '..')
const dirs: string[] = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

test('knip reports an export nothing imports, in the model accounts too', () => {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-knip-'))
  dirs.push(dir)
  const files = {
    'package.json': '{ "name": "planted", "workspaces": ["apps/*"] }',
    'apps/server/package.json': '{ "name": "server", "type": "module", "main": "src/main.ts" }',
    'apps/server/src/main.ts':
      "import { used } from './modules/agents/model-accounts/index.ts'\nconsole.log(used)\n",
    'apps/server/src/modules/agents/model-accounts/index.ts':
      'export const used = 1\nexport const gone = 2\n',
  }
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  copyFileSync(join(ROOT, 'knip.jsonc'), join(dir, 'knip.jsonc'))
  const run = spawnSync(
    join(ROOT, 'node_modules/.bin/knip'),
    ['--directory', dir, '--include', 'exports', '--no-progress'],
    { encoding: 'utf8', timeout: 120_000 },
  )
  assert.equal(run.status, 1, run.stdout + run.stderr)
  assert.match(run.stdout, /gone\s+apps\/server\/src\/modules\/agents\/model-accounts\/index\.ts/)
})
