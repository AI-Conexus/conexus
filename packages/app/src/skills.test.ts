import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { APP_CALL_LIMITS } from '@conexus/app-contract'
import { validateSkillContent } from '@mastra/core/skills'
import { readSkills } from './skills.ts'
import { STARTER_DIR } from './starter.ts'

// The repository's node_modules holds the starter's packages at their versions, as an app's install
// would, so no test reaches the registry (T14).
const MODULES = join(resolve(import.meta.dirname, '../../..'), 'node_modules')
// What npm could not hoist beside the web's other version of the same package.
const OWN_MODULES = join(resolve(import.meta.dirname, '..'), 'node_modules')
const SKILLS = readSkills()
/** The client an app's screens call its operations with, which the examples import. */
const CLIENT = `import { createApi } from '@conexus/app'
import { operations } from '../../shared/operations'

export const api = createApi(operations)
`
// The server side runs in a Worker, so a handler that reaches for `document` fails. The SDK is
// read from its sources, which import each other by `.ts` name.
const PROGRAMS = {
  'tsconfig.screens.json': {
    extends: './tsconfig.json',
    compilerOptions: { allowImportingTsExtensions: true },
    include: ['src'],
  },
  'tsconfig.server.json': {
    extends: './tsconfig.json',
    compilerOptions: { allowImportingTsExtensions: true, lib: ['ES2022', 'WebWorker'], types: [] },
    include: ['server', 'shared'],
  },
}

/** Every `.ts` and `.tsx` example of the skills, by `<skill>/<file>`, with the path its first line names in the app. */
const EXAMPLES = new Map<string, { place: string; text: string }>(
  SKILLS.flatMap(({ directory, references }) =>
    Object.entries(references)
      .filter(([name]) => /\.tsx?$/.test(name))
      .map(([name, text]) => {
        const place = /^\/\/ In the app: (\S+)\n/.exec(text)?.[1]
        assert.ok(place, `${directory}/${name} names its place in the app on its first line`)
        return [`${directory}/${name}`, { place, text }] as const
      }),
  ),
)

const DATA = ['conexus-data/operations.ts', 'conexus-data/handlers.ts']
const SCREENS = ['conexus-app/failure.ts', 'conexus-app/dashboard.tsx']
/** The three forms of an app `conexus-app` teaches, each the starter with its examples. */
const FORMS = {
  page: ['conexus-app/page.tsx'],
  panel: [...DATA, ...SCREENS, 'conexus-app/panel.tsx'],
  system: [
    ...DATA,
    ...SCREENS,
    'conexus-app/shell.tsx',
    'conexus-app/ticket-status.tsx',
    'conexus-app/list.tsx',
    'conexus-app/record.tsx',
    'conexus-app/form.tsx',
  ],
} as const

function appOf(t: TestContext, examples: readonly string[], change = (text: string) => text) {
  const root = mkdtempSync(join(tmpdir(), 'conexus-skills-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  cpSync(STARTER_DIR, root, { recursive: true, filter: (path) => !path.includes('node_modules') })
  mkdirSync(join(root, 'node_modules'))
  const linked = new Map(readdirSync(MODULES).map((name) => [name, join(MODULES, name)]))
  for (const name of readdirSync(OWN_MODULES)) linked.set(name, join(OWN_MODULES, name))
  linked.delete('.conexus')
  for (const [name, target] of linked) symlinkSync(target, join(root, 'node_modules', name))
  for (const [name, program] of Object.entries(PROGRAMS))
    writeFileSync(join(root, name), JSON.stringify(program))
  if (examples.includes('conexus-data/operations.ts')) {
    mkdirSync(join(root, 'src/conexus'), { recursive: true })
    writeFileSync(join(root, 'src/conexus/api.gen.ts'), CLIENT)
  }
  for (const key of examples) {
    const example = EXAMPLES.get(key)
    assert.ok(example, key)
    mkdirSync(dirname(join(root, example.place)), { recursive: true })
    writeFileSync(join(root, example.place), change(example.text))
  }
  return root
}

/** Type-checks the app with the starter's own compiler options; an app of screens alone has no server program. */
function typed(root: string, examples: readonly string[]) {
  const names = examples.includes('conexus-data/operations.ts')
    ? Object.keys(PROGRAMS)
    : ['tsconfig.screens.json']
  return names.map((name) => {
    const ran = spawnSync(join(MODULES, '.bin/tsc'), ['-p', name, '--pretty', 'false'], {
      cwd: root,
      encoding: 'utf8',
    })
    return { name, status: ran.status, output: `${ran.stdout}${ran.stderr}` }
  })
}

test('cada skill passa em validateSkillContent e o corpo não guarda exemplo fora das referências', () => {
  assert.deepEqual(
    SKILLS.map(({ directory }) => directory),
    ['conexus-app', 'conexus-build', 'conexus-data', 'conexus-plan-change', 'conexus-plan-new'],
  )
  for (const { directory, content } of SKILLS) {
    const result = validateSkillContent({ content, directoryName: directory })
    assert.deepEqual([result.errors, result.warnings], [[], []], directory)
    // Every example is a reference the check below compiles, never a block it would not see.
    assert.doesNotMatch(content, /```tsx?\n/, directory)
  }
})

test('nenhuma skill ensina o caminho conexus/, o runner, o CTE nem a casca do OS', () => {
  for (const { directory, content, references } of SKILLS) {
    for (const text of [content, ...Object.values(references)]) {
      assert.doesNotMatch(text, /conexus_run_operation|`conexus\/|WITH \w+ AS \(|Prévia/, directory)
    }
  }
})

for (const [form, examples] of Object.entries(FORMS)) {
  test(`os exemplos da forma ${form} tipam contra o starter e o SDK`, (t) => {
    for (const { name, status, output } of typed(appOf(t, examples), examples))
      assert.equal(status, 0, `${name}\n${output}`)
  })
}

test('cada exemplo entra em alguma forma, e as formas cobrem página, painel e sistema', () => {
  const used = new Set(Object.values(FORMS).flat())
  assert.deepEqual(
    [...EXAMPLES.keys()].filter((key) => !used.has(key)),
    [],
  )
  const app = SKILLS.find(({ directory }) => directory === 'conexus-app')?.content ?? ''
  for (const heading of ['**Page.**', '**Panel.**', '**System.**']) assert.ok(app.includes(heading))
})

test('um exemplo quebrado falha na conferência', (t) => {
  const broken = appOf(t, FORMS.system, (text) =>
    text.replace("accessor('subject'", "accessor('assunto'"),
  )
  const [screens] = typed(broken, FORMS.system)
  assert.notEqual(screens?.status, 0)
  assert.match(screens?.output ?? '', /chamados\.tsx\(\d+,\d+\): error TS/)
})

test('os limites de uma chamada que conexus-data diz são os do contrato', () => {
  const data = SKILLS.find(({ directory }) => directory === 'conexus-data')?.content ?? ''
  const { cpuMs, dbCallsPerCall, callDeadlineMs, statementTimeoutMs } = APP_CALL_LIMITS
  assert.ok(
    data.includes(
      `${cpuMs} ms of CPU and ${dbCallsPerCall} \`db\` calls, ${callDeadlineMs / 1000} s in all, and ${statementTimeoutMs / 1000} s per statement`,
    ),
  )
})

test('conexus-data manda parar e dizer à pessoa quando falta uma peça de @conexus/app', () => {
  const data = SKILLS.find(({ directory }) => directory === 'conexus-data')?.content ?? ''
  assert.match(
    data,
    /When one is missing from the installed `@conexus\/app`.*stop and tell the person which piece is missing.*Never imitate the piece on the screen or in a handler, and never say the rule holds\./,
  )
})
