import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { plant, ROOT, removePlanted } from './test-rules.ts'

after(removePlanted)

function refusedBy(sources: Readonly<Record<string, string>>) {
  const dir = plant({
    'package.json': '{"type":"module"}',
    'tsconfig.json': '{"extends":"./tsconfig.base.json","include":["src"]}',
    ...sources,
  })
  cpSync(join(ROOT, 'tsconfig.base.json'), join(dir, 'tsconfig.base.json'))
  symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'))

  const run = spawnSync(
    process.execPath,
    [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json', '--pretty', 'false'],
    { cwd: dir, encoding: 'utf8', timeout: 120_000 },
  )

  return [...run.stdout.matchAll(/^(src\/\S+?)\(\d+,\d+\): error (TS\d+)/gm)].map(
    ([, file, code]) => [file, code],
  )
}

test('TypeScript recusa um arquivo de dentro do @conexus/agents e aceita a porta do pacote', () => {
  assert.deepEqual(
    refusedBy({
      'src/door.ts': "export type { BuilderDeps } from '@conexus/agents'\n",
      'src/inside.ts':
        "export type { BuilderDeps } from '@conexus/agents/src/builder/controller.ts'\n",
    }),
    [['src/inside.ts', 'TS2307']],
  )
})

test('TypeScript recusa um arquivo de dentro do @conexus/app-authoring e aceita a porta do pacote', () => {
  assert.deepEqual(
    refusedBy({
      'src/door.ts': "export { starterDir } from '@conexus/app-authoring'\n",
      'src/inside.ts': "export { starterDir } from '@conexus/app-authoring/src/index.ts'\n",
    }),
    [['src/inside.ts', 'TS2307']],
  )
})
