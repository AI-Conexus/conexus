import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, before, test } from 'node:test'

// Plants each refusal of scripts/conexus-code.grit, and the Biome rules turned on beside it, in a
// copy of the configuration, and plants the code each rule must accept.

const ROOT = resolve(import.meta.dirname, '..')
const dirs: string[] = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

const SERVER = 'apps/server/src/modules/a'
const BAD: Record<string, [string, string]> = {
  'C27 JSON.parse': [`${SERVER}/c27a.ts`, 'export const v = JSON.parse("1")\n'],
  'C27 .json()': [
    `${SERVER}/c27b.ts`,
    'export async function f(r: Response) {\n  return await r.json()\n}\n',
  ],
  'C48 Error code': [`${SERVER}/c48.ts`, "export const e = new Error('SOME_CODE')\n"],
  'C53 literal return': [
    `${SERVER}/c53a.ts`,
    'export function f() {\n  try {\n    return g()\n  } catch {\n    return null\n  }\n}\nfunction g() {\n  return 1\n}\n',
  ],
  'C53 bare return': [
    `${SERVER}/c53b.ts`,
    'export function f() {\n  try {\n    g()\n  } catch (e) {\n    return\n  }\n}\nfunction g() {}\n',
  ],
  'C53 log then literal': [
    `${SERVER}/c53h.ts`,
    'export function f(g: () => number[]) {\n  try {\n    return g()\n  } catch (e) {\n    console.info(e)\n    return []\n  }\n}\n',
  ],
  noConsole: [`${SERVER}/log.ts`, "console.log('x')\n"],
  'C53 comment only': [
    `${SERVER}/c53c.ts`,
    'export function f() {\n  try {\n    g()\n  } catch {\n    // ignore\n  }\n}\nfunction g() {\n  return 1\n}\n',
  ],
  'C53 .catch literal': [
    `${SERVER}/c53d.ts`,
    'export function f(p: Promise<number>) {\n  return p.catch(() => undefined)\n}\n',
  ],
  'C53 empty list return': [
    `${SERVER}/c53e.ts`,
    'export function f() {\n  try {\n    return g()\n  } catch {\n    return []\n  }\n}\nfunction g() {\n  return 1\n}\n',
  ],
  'C53 empty object return': [
    `${SERVER}/c53f.ts`,
    'export function f() {\n  try {\n    return g()\n  } catch {\n    return {}\n  }\n}\nfunction g() {\n  return 1\n}\n',
  ],
  'C53 .catch empty list': [
    `${SERVER}/c53g.ts`,
    'export function f(p: Promise<number>) {\n  return p.catch(() => [])\n}\n',
  ],
  'C23 id string': [
    `${SERVER}/c23a.ts`,
    'export function f(companyId: string) {\n  return companyId\n}\n',
  ],
  'C23 id string | null': [`${SERVER}/c23b.ts`, 'export type T = { personId: string | null }\n'],
  'C23 id string in the agents': [
    'packages/agents/src/builder/c23c.ts',
    'export type T = { personId: string }\n',
  ],
  'T24 controller event': [
    `${SERVER}/t26a.test.ts`,
    "export const e = { type: 'message_update', event: { type: 'text-delta', delta: 'oi' } }\n",
  ],
  'T24 stored row': [
    `${SERVER}/t26b.test.ts`,
    "export const row = { role: 'assistant', content: { suspendedTools: {} } }\n",
  ],
  'T24 shorthand row key': [
    `${SERVER}/t26c.test.ts`,
    'const submittedPlan = {}\nexport const row = { submittedPlan }\n',
  ],
  'C56 neondb literal': [`${SERVER}/n1.ts`, "export const db = 'neondb'\n"],
  'C56 neondb_owner literal': [`${SERVER}/n2.ts`, 'export const owner = "neondb_owner"\n'],
  useThrowOnlyError: [`${SERVER}/t.ts`, "export function f() {\n  throw 'x'\n}\n"],
  useExhaustiveSwitchCases: [
    `${SERVER}/s.ts`,
    "export function f(k: 'a' | 'b') {\n  switch (k) {\n    case 'a':\n      return 1\n  }\n  return 0\n}\n",
  ],
  noExcessiveCognitiveComplexity: [
    `${SERVER}/cc.ts`,
    'export function f(a: number[]) {\n  for (const x of a) {\n    for (const y of a) {\n      for (const z of a) {\n        for (const w of a) {\n          if (x > y) {\n            if (z > w) return 1\n          }\n        }\n      }\n    }\n  }\n  return 0\n}\n',
  ],
  noFloatingPromises: [
    `${SERVER}/p.ts`,
    'async function g() {\n  return 1\n}\nexport function f() {\n  g()\n}\n',
  ],
}
const GOOD: Record<string, string> = {
  [`${SERVER}/ok1.ts`]: [
    "import { z } from 'zod'",
    'const S = z.number()',
    'export async function f(r: Response) {',
    '  const a = S.parse(JSON.parse("1"))',
    '  const b = S.safeParse(await r.json())',
    '  const c = S.parse(await r.json().catch(() => ({})))',
    '  return [a, b, c]',
    '}',
    // z.json() is Zod's schema of a JSON value, not a reply's .json().
    'export const Json = z.json()',
    '',
  ].join('\n'),
  [`${SERVER}/ok2.ts`]: [
    "export const e = new Error('the reply passed the cap')",
    // A catch that handles its own error and throws the rest, and one that shows it and stops.
    'export function i(g: () => number, mine: (e: unknown) => boolean) {',
    '  try {',
    '    return g()',
    '  } catch (error) {',
    '    if (!mine(error)) throw error',
    '    return null',
    '  }',
    '}',
    'export function j(g: () => void, show: (e: unknown) => void) {',
    '  try {',
    '    g()',
    '  } catch (error) {',
    '    show(error)',
    '    return',
    '  }',
    '}',
    'export function h(traceId: string, keyId: string, id: number) {',
    '  return [traceId, keyId, id]',
    '}',
    '',
  ].join('\n'),
  // A terminal program and a Worker write to the console on purpose.
  'packages/connectors/scripts/ok8.ts': "console.log('usage')\n",
  'apps/app-dispatcher/src/ok9.ts': "console.error('{}')\n",
  'apps/web/src/features/ok3.ts': 'export function f(companyId: string) {\n  return companyId\n}\n',
  'apps/server/src/infra/neon/neon.ts':
    "export const COMPANY_DATABASE = 'neondb'\nexport const OWNER_ROLE = 'neondb_owner'\n",
  [`${SERVER}/ok7.test.ts`]: "export const db = 'neondb'\nexport const owner = 'neondb_owner'\n",
  [`${SERVER}/ok5.test.ts`]: 'export const v = JSON.parse("1")\n',
  [`${SERVER}/ok6.test.ts`]: [
    "import { nativeRecording } from '../../testing/test-recordings.ts'",
    "const { events } = nativeRecording('cited')",
    "export const hub = { type: 'turnEnd', reason: 'complete' }",
    "export const text = { type: 'text', delta: 'oi' }",
    'export const first = events[0]',
    '',
  ].join('\n'),
}

let output = ''
before(() => {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-code-'))
  dirs.push(dir)
  const config = JSON.parse(readFileSync(join(ROOT, 'biome.json'), 'utf8'))
  delete config.vcs
  writeFileSync(join(dir, 'biome.json'), JSON.stringify(config))
  mkdirSync(join(dir, 'scripts'))
  for (const grit of [
    'w25.grit',
    'conexus-code.grit',
    'neon-names.grit',
    'library-shapes.grit',
    'test-waits.grit',
    'test-css-classes.grit',
  ]) {
    cpSync(join(ROOT, 'scripts', grit), join(dir, 'scripts', grit))
  }
  const files = { ...Object.fromEntries(Object.values(BAD)), ...GOOD }
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  const run = spawnSync(
    join(ROOT, 'node_modules/.bin/biome'),
    ['lint', '--colors=off', '--max-diagnostics=500', 'apps', 'packages'],
    { cwd: dir, encoding: 'utf8', timeout: 120_000 },
  )
  output = run.stdout + run.stderr
})

function marker(name: string): string {
  if (name.startsWith('T24')) return '× T24:'
  if (!name.startsWith('C')) return name
  const rule = name.split(' ')[0]
  return `× ${rule === 'C48' ? 'C48, C49' : rule}:`
}

for (const [name, [file]] of Object.entries(BAD)) {
  test(`Biome recusa ${name}`, () => {
    const blocks = output.split(/\n(?=\S+:\d+:\d+ )/)
    assert.ok(
      blocks.some((block) => block.startsWith(`${file}:`) && block.includes(marker(name))),
      output,
    )
  })
}

test('Biome aceita o código que as regras de conexus-code.grit deixam passar', () => {
  const flagged = [...output.matchAll(/^(\S*\/ok\d[^:\s]*):\d+:\d+ /gm)].map(([, file]) => file)
  assert.deepEqual(flagged, [], output)
})

test('cada recusa de conexus-code.grit e de library-shapes.grit diz a regra do guia', () => {
  for (const rule of ['C23', 'C27', 'C48, C49', 'C53', 'C56', 'T24']) {
    assert.ok(output.includes(`× ${rule}: `), `${rule} has no message`)
  }
})
