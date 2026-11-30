import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { plant, ROOT, removePlanted } from './test-rules.ts'

after(removePlanted)

test('TypeScript recusa um arquivo de dentro do @conexus/agents e aceita a porta do pacote', () => {
  const dir = plant({
    'package.json': '{"type":"module"}',
    'tsconfig.json': '{"extends":"./tsconfig.base.json","include":["src"]}',
    'src/door.ts': "export type { BuilderDeps } from '@conexus/agents'\n",
    'src/inside.ts':
      "export type { BuilderDeps } from '@conexus/agents/src/builder/controller.ts'\n",
  })
  cpSync(join(ROOT, 'tsconfig.base.json'), join(dir, 'tsconfig.base.json'))
  symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'))

  const run = spawnSync(
    process.execPath,
    [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json', '--pretty', 'false'],
    { cwd: dir, encoding: 'utf8', timeout: 120_000 },
  )

  const refused = [...run.stdout.matchAll(/^(src\/\S+?)\(\d+,\d+\): error (TS\d+)/gm)]
  assert.deepEqual(
    refused.map(([, file, code]) => [file, code]),
    [['src/inside.ts', 'TS2307']],
    run.stdout,
  )
})
