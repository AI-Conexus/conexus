import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { validateSkillContent } from '@mastra/core/skills'
import { skillsDir, starterDir } from './index.ts'

// The repository's node_modules holds the starter's packages at their versions, as an app's install
// would, so no test reaches the registry (T14).
const MODULES = join(resolve(import.meta.dirname, '../../..'), 'node_modules')
// What npm could not hoist beside the web's other version of the same package.
const OWN_MODULES = join(resolve(import.meta.dirname, '..'), 'node_modules')

const SKILLS = readdirSync(skillsDir)
  .sort()
  .map((name) => {
    const references = join(skillsDir, name, 'references')
    const files = existsSync(references) ? readdirSync(references).sort() : []
    return {
      name,
      content: readFileSync(join(skillsDir, name, 'SKILL.md'), 'utf8'),
      references: new Map(
        files.map((file) => [file, readFileSync(join(references, file), 'utf8')]),
      ),
    }
  })
const TEXTS = SKILLS.flatMap((skill) => [skill.content, ...skill.references.values()])

/** Every `.ts` and `.tsx` example, by file name, with the place in the app its first line names. */
const EXAMPLES = new Map(
  SKILLS.flatMap((skill) =>
    [...skill.references]
      .filter(([file]) => /\.tsx?$/.test(file))
      .map(([file, text]) => {
        const place = /^\/\/ In the app: (\S+)\n/.exec(text)?.[1]
        assert.ok(place, `${skill.name}/${file} names its place in the app on its first line`)
        return [file, { place, text }] as const
      }),
  ),
)

const RECORDS = [
  'shell.tsx',
  'tickets.ts',
  'ticket-status.tsx',
  'list.tsx',
  'record.tsx',
  'form.tsx',
]
/** The three forms of an app that `conexus-app-screens` teaches, each the starter plus its examples. */
const FORMS = {
  page: ['page.tsx'],
  panel: ['tickets.ts', 'ticket-status.tsx', 'panel.tsx', 'dashboard.tsx'],
  system: [...RECORDS, 'dashboard.tsx'],
} as const

function copyOfStarter(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'conexus-app-authoring-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  cpSync(starterDir, root, { recursive: true, filter: (path) => !path.includes('node_modules') })
  mkdirSync(join(root, 'node_modules'))
  const linked = new Map(readdirSync(MODULES).map((name) => [name, join(MODULES, name)]))
  for (const name of readdirSync(OWN_MODULES)) linked.set(name, join(OWN_MODULES, name))
  linked.delete('.conexus')
  for (const [name, target] of linked) symlinkSync(target, join(root, 'node_modules', name))
  return root
}

function appOf(t: TestContext, examples: readonly string[], change = (text: string) => text) {
  const root = copyOfStarter(t)
  for (const file of examples) {
    const example = EXAMPLES.get(file)
    assert.ok(example, file)
    mkdirSync(dirname(join(root, example.place)), { recursive: true })
    writeFileSync(join(root, example.place), change(example.text))
  }
  return root
}

function run(root: string, binary: string, args: readonly string[]) {
  const ran = spawnSync(join(MODULES, '.bin', binary), args, {
    cwd: root,
    encoding: 'utf8',
    timeout: 120_000,
  })
  return { status: ran.status, output: `${ran.stdout}${ran.stderr}` }
}

// `-p tsconfig.json` is the program `npm run check` types, so an example passes here as in an app.
function typed(root: string) {
  return run(root, 'tsc', ['-p', 'tsconfig.json', '--pretty', 'false'])
}

test('as skills do pacote são as três de construção de app', () => {
  assert.deepEqual(
    SKILLS.map((skill) => skill.name),
    ['conexus-app-build', 'conexus-app-plan', 'conexus-app-screens'],
  )
})

test('cada skill passa em validateSkillContent sem erro nem aviso, e os exemplos de código ficam nas referências', () => {
  for (const { name, content } of SKILLS) {
    const result = validateSkillContent({ content, directoryName: name })
    assert.deepEqual([result.errors, result.warnings], [[], []], name)
    // An example the type check does not compile can drift from the starter unseen.
    assert.doesNotMatch(content, /```tsx?\n/, name)
  }
})

test('toda skill, referência e arquivo do modelo inicial que as skills citam existe', () => {
  const names = new Set(SKILLS.map((skill) => skill.name))
  for (const { name, content, references } of SKILLS) {
    for (const [, cited] of content.matchAll(/`references\/([\w.-]+)`/g))
      assert.ok(references.has(cited ?? ''), `${name} cites references/${cited}`)
    for (const text of [content, ...references.values()])
      for (const [cited] of text.matchAll(/conexus-app-[a-z]+/g))
        assert.ok(names.has(cited), `${name} cites the skill ${cited}`)
  }
  const cited = TEXTS.flatMap((text) =>
    Array.from(
      text.matchAll(/`(src\/(?:main\.tsx|styles\.css|lib\/[\w-]+\.ts|components\/ui\/[\w-]*))`/g),
    ),
  )
  assert.ok(cited.length > 0)
  for (const [, path] of cited) assert.ok(existsSync(join(starterDir, path ?? '')), path)
})

for (const [form, examples] of Object.entries(FORMS)) {
  test(`os exemplos da forma ${form} tipam contra o modelo inicial`, (t) => {
    const { status, output } = typed(appOf(t, examples))
    assert.equal(status, 0, output)
  })
}

test('cada exemplo entra em alguma forma, e a skill de telas nomeia as três', () => {
  const used = new Set<string>(Object.values(FORMS).flat())
  assert.deepEqual(
    [...EXAMPLES.keys()].filter((file) => !used.has(file)),
    [],
  )
  const screens = SKILLS.find((skill) => skill.name === 'conexus-app-screens')?.content ?? ''
  for (const heading of ['**Page.**', '**Panel.**', '**System.**'])
    assert.ok(screens.includes(heading), heading)
})

test('um exemplo quebrado falha na conferência e o nome do arquivo sai na saída', (t) => {
  const broken = appOf(t, FORMS.system, (text) =>
    text.replace("accessor('subject'", "accessor('assunto'"),
  )
  const { status, output } = typed(broken)
  assert.notEqual(status, 0)
  assert.match(output, /src\/routes\/chamados\.tsx\(\d+,\d+\): error TS/)
})

test('uma cópia limpa do modelo inicial constrói e deixa dist/index.html, o que o publish sobe', (t) => {
  const root = copyOfStarter(t)
  const { status, output } = run(root, 'vite', ['build'])
  assert.equal(status, 0, output)
  assert.ok(existsSync(join(root, 'dist/index.html')))
})

test('o sistema inteiro dos exemplos constrói', (t) => {
  const root = appOf(t, FORMS.system)
  const { status, output } = run(root, 'vite', ['build'])
  assert.equal(status, 0, output)
})

test('toda cor de gráfico que as skills citam existe no modelo inicial, no claro e no escuro', () => {
  const numbers = TEXTS.flatMap((text) =>
    Array.from(text.matchAll(/--chart-(\d+)/g), (found) => Number(found[1])),
  )
  assert.ok(numbers.length > 0, 'the skills name chart tokens')
  // The skill names the range by its ends, so they stand for every token between.
  const named = Array.from(
    { length: Math.max(...numbers) - Math.min(...numbers) + 1 },
    (_, at) => `--chart-${Math.min(...numbers) + at}`,
  )
  const css = readFileSync(join(starterDir, 'src/styles.css'), 'utf8')
  const dark = css.slice(css.indexOf('prefers-color-scheme: dark'), css.indexOf('@theme inline'))
  const light = css.slice(0, css.indexOf('prefers-color-scheme: dark'))
  for (const token of named) {
    assert.match(light, new RegExp(`${token}:\\s*#`), `${token} in the light theme`)
    assert.match(dark, new RegExp(`${token}:\\s*#`), `${token} in the dark theme`)
  }
})
