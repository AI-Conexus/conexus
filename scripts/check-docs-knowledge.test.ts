import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'
import {
  check,
  checkTree,
  OTHER,
  plant,
  removeChecked,
  STACK_TREE,
  stack,
} from './test-check-docs.ts'

after(removeChecked)

const GENERATOR = resolve(import.meta.dirname, 'knowledge-index.ts')
const PAGE = 'knowledge/data/lake.md'
const INDEX = 'knowledge/llms.txt'
const CODE = 'apps/server/src/hub/lake/'

const FIELDS = {
  title: 'title: Lake',
  description: 'description: The lake on AWS.',
  packages: 'packages: ["@conexus/c"]',
  code: `code: [${CODE}]`,
}

function page(changes: Partial<typeof FIELDS> = {}, body = '# Lake\n'): string {
  return ['---', ...Object.values({ ...FIELDS, ...changes }), '---', '', body].join('\n')
}

const TREE: Record<string, string> = {
  ...STACK_TREE,
  'docs/reference/stack.md': stack('fastify', 'yaml', ...OTHER),
  'apps/c/package.json': JSON.stringify({ name: '@conexus/c' }),
  [`${CODE}public.ts`]: '',
  [PAGE]: page(),
  [INDEX]: '# Conexus knowledge\n\n- [Lake](data/lake.md): The lake on AWS.\n',
}

function refused(changes: Record<string, string>, line: string) {
  const run = check({ ...TREE, ...changes })
  assert.equal(run.status, 1, run.stdout)
  assert.equal(run.stderr, `${line}\n`)
}

function accepted(changes: Record<string, string>) {
  const run = check({ ...TREE, ...changes })
  assert.equal(run.status, 0, run.stderr)
}

test('aceita a página com os quatro campos e o índice em dia', () => accepted({}))

test('aceita em code um arquivo, e uma pasta com ou sem a barra do fim', () => {
  accepted({ [PAGE]: page({ code: `code: [${CODE}public.ts, apps/server/src/hub/lake]` }) })
})

const BAD_FIELDS: [string, Partial<typeof FIELDS>, string][] = [
  ['sem description', { description: '' }, 'description'],
  ['com title vazio', { title: 'title: "  "' }, 'title'],
  ['com description de duas linhas', { description: 'description: "a\\nb"' }, 'description'],
  ['com packages vazio', { packages: 'packages: []' }, 'packages'],
  ['com dois pacotes de fora de @conexus', { packages: 'packages: [fastify, yaml]' }, 'packages'],
  ['com code vazio', { code: 'code: []' }, 'code'],
  ['com YAML que não se lê', { title: 'title: [' }, 'yaml'],
]

for (const [form, changes, field] of BAD_FIELDS) {
  test(`recusa knowledge-frontmatter: uma página ${form}`, () => {
    refused({ [PAGE]: page(changes) }, `knowledge-frontmatter: ${PAGE}: ${field}`)
  })
}

test('recusa knowledge-frontmatter: uma página sem frontmatter, um campo por linha', () => {
  const run = check({ ...TREE, [PAGE]: '# Lake\n' })
  assert.equal(run.status, 1)
  assert.deepEqual(
    run.stderr.trim().split('\n'),
    Object.keys(FIELDS).map((field) => `knowledge-frontmatter: ${PAGE}: ${field}`),
  )
})

test('recusa knowledge-package: um pacote que nenhum workspace tem', () => {
  refused(
    { [PAGE]: page({ packages: 'packages: ["@conexus/c", "@conexus/nao-existe"]' }) },
    `knowledge-package: ${PAGE}: @conexus/nao-existe`,
  )
})

for (const gone of [
  'apps/server/src/hub/sumiu/',
  'apps/server/src/hub/lak',
  `${CODE}public.ts/`,
  'hub/lake/public.ts',
  './apps/server/src/hub/lake/',
]) {
  test(`recusa knowledge-code: ${gone}`, () => {
    refused(
      { [PAGE]: page({ code: `code: [${CODE}, "${gone}"]` }) },
      `knowledge-code: ${PAGE}: ${gone}`,
    )
  })
}

test('o corpo da página responde às checagens dos documentos: caminho, link e regra', () => {
  refused(
    { [PAGE]: page({}, 'See `hub/lake/gone.ts`.\n') },
    `path-missing: ${PAGE}: hub/lake/gone.ts`,
  )
  refused({ [PAGE]: page({}, 'See [gone](gone.md).\n') }, `broken-link: ${PAGE}: gone.md`)
  refused(
    { [PAGE]: page({}, 'Obey C9.\n') },
    `rule-missing: ${PAGE}: C9 is cited and defined nowhere`,
  )
})

function pageOf(count: number): string {
  const own = page().split(/\s+/).filter(Boolean).length
  return page() + 'word '.repeat(count - own)
}

test('uma página tem até 1.500 palavras', () => {
  accepted({ [PAGE]: pageOf(1500) })
  refused({ [PAGE]: pageOf(1501) }, `document-too-long: ${PAGE}: 1501 words, the ceiling is 1500`)
})

const STALE = `knowledge-index-stale: ${INDEX}: run npm run knowledge`

test('recusa knowledge-index-stale: o índice editado à mão', () => {
  refused({ [INDEX]: `${TREE[INDEX]}- extra\n` }, STALE)
})

test('recusa knowledge-index-stale: uma página nova sem gerar o índice', () => {
  refused({ 'knowledge/data/copies.md': page() }, STALE)
})

test('recusa knowledge-index-stale: páginas sem índice', () => {
  const { [INDEX]: _, ...withoutIndex } = TREE
  const run = check(withoutIndex)
  assert.equal(run.status, 1)
  assert.equal(run.stderr, `${STALE}\n`)
})

test('recusa knowledge-index-stale: um README de pacote novo', () => {
  refused({ 'packages/a/README.md': '# A\n' }, STALE)
})

test('recusa knowledge-index-stale: um README de pacote, sem página nem índice', () => {
  const run = check({ 'packages/a/README.md': '# A\n' })
  assert.equal(run.status, 1, run.stdout)
  assert.equal(run.stderr, `${STALE}\n`)
})

function generate(dir: string) {
  return spawnSync('node', [GENERATOR, dir], { encoding: 'utf8', timeout: 120_000 })
}

test('o gerador ordena por caminho, lista os READMEs dos pacotes, deixa o da pasta de fora e repete o mesmo arquivo', () => {
  const dir = plant({
    ...TREE,
    'knowledge/AGENTS.md': '# Knowledge\n',
    'knowledge/overview.md': page({ title: 'title: Overview' }),
    'knowledge/agents/builder.md': page({ title: 'title: Builder' }),
    'packages/b/README.md': '\n# Package B [beta]\n\nText.\n',
    'packages/a/README.md': 'Package A\n',
  })
  const expected = [
    '# Conexus knowledge',
    '',
    '- [Builder](agents/builder.md): The lake on AWS.',
    '- [Lake](data/lake.md): The lake on AWS.',
    '- [Overview](overview.md): The lake on AWS.',
    '- [Package A](../packages/a/README.md)',
    '- [Package B \\[beta\\]](../packages/b/README.md)',
    '',
  ].join('\n')
  for (const _ of [1, 2]) {
    const run = generate(dir)
    assert.equal(run.status, 0, run.stderr)
    assert.equal(readFileSync(join(dir, INDEX), 'utf8'), expected)
  }
  const checked = checkTree(dir)
  assert.equal(checked.status, 0, checked.stderr)
})

test('o colchete e a barra invertida de um título não quebram o link do índice', () => {
  const dir = plant({ ...TREE, [PAGE]: page({ title: "title: 'A ] b [ c \\'" }) })
  assert.equal(generate(dir).status, 0)
  assert.equal(
    readFileSync(join(dir, INDEX), 'utf8'),
    '# Conexus knowledge\n\n- [A \\] b \\[ c \\\\](data/lake.md): The lake on AWS.\n',
  )
})

test('sem nenhuma página, nem a pasta, o gerador a cria com um índice de uma linha', () => {
  const dir = plant({})
  assert.equal(generate(dir).status, 0)
  assert.equal(readFileSync(join(dir, INDEX), 'utf8'), '# Conexus knowledge\n')
})

test('o gerador recusa a página sem um campo e não escreve o índice', () => {
  const dir = plant({ [PAGE]: page({ title: '' }) })
  const run = generate(dir)
  assert.equal(run.status, 1)
  assert.equal(run.stderr, `knowledge-frontmatter: ${PAGE}: title\n`)
  assert.equal(existsSync(join(dir, INDEX)), false)
})

function git(dir: string, ...args: string[]) {
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    stdio: 'ignore',
    timeout: 30_000,
  })
}

function committed(): string {
  const dir = plant(TREE)
  git(dir, 'init', '-q')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'base')
  git(dir, 'tag', 'base')
  return dir
}

const COVERS = `pages covering changed files: ${PAGE} (${CODE})`

test('com --base, nomeia a página que cobre um arquivo mudado e não reprova', () => {
  const dir = committed()
  writeFileSync(join(dir, CODE, 'public.ts'), 'changed\n')
  writeFileSync(join(dir, CODE, 'other.ts'), 'new\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'change')
  const run = checkTree(dir, '--base', 'base')
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(
    run.stdout.split('\n').filter((line) => line.startsWith('pages covering')),
    [COVERS],
  )
})

test('com --base, um arquivo que sai da pasta coberta conta pelo caminho de onde saiu', () => {
  const dir = committed()
  writeFileSync(join(dir, CODE, 'kept.ts'), '')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'kept')
  git(dir, 'tag', '-f', 'base')
  git(dir, 'mv', `${CODE}public.ts`, 'apps/server/moved.ts')
  git(dir, 'commit', '-qm', 'move')
  const run = checkTree(dir, '--base', 'base')
  assert.equal(run.status, 0, run.stderr)
  assert.ok(run.stdout.split('\n').includes(COVERS), run.stdout)
})

test('com --base, um diff fora das pastas cobertas não nomeia página', () => {
  const dir = committed()
  writeFileSync(join(dir, 'AGENTS.md'), 'Changed.\n')
  git(dir, 'commit', '-qam', 'docs')
  const run = checkTree(dir, '--base', 'base')
  assert.equal(run.status, 0, run.stderr)
  assert.doesNotMatch(run.stdout, /pages covering/)
})

test('com --base que o git não conhece, diz numa linha e não reprova', () => {
  const run = checkTree(committed(), '--base', 'nao-existe')
  assert.equal(run.status, 0, run.stderr)
  assert.equal(run.stderr, '')
  assert.ok(
    run.stdout
      .split('\n')
      .includes('pages covering changed files: not listed, git cannot diff nao-existe...HEAD'),
    run.stdout,
  )
})

/** Commits the files over the base tree and returns the warning lines of a check against it. */
function warningsAfter(changes: Record<string, string>): string[] {
  const dir = committed()
  for (const [path, content] of Object.entries(changes)) writeFileSync(join(dir, path), content)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'change')
  const run = checkTree(dir, '--base', 'base')
  assert.equal(run.status, 0, run.stderr)
  return run.stdout.split('\n').filter((line) => line.startsWith('::'))
}

function warning(files: string): string {
  return `::warning file=${PAGE}::O diff muda arquivos do code desta página, e ela não muda: ${files}. Atualize a página neste pull request ou no próximo (delivery L21).`
}

test('com --base, tocar o code sem mudar a página avisa uma vez, com cada arquivo da pasta e nenhum de fora', () => {
  assert.deepEqual(
    warningsAfter({
      [`${CODE}public.ts`]: 'changed\n',
      [`${CODE}other.ts`]: 'new\n',
      'apps/c/outside.ts': 'new\n',
    }),
    [warning(`${CODE}other.ts, ${CODE}public.ts`)],
  )
})

test('com --base, tocar o code e mudar a página no mesmo diff não avisa', () => {
  assert.deepEqual(
    warningsAfter({ [`${CODE}public.ts`]: 'changed\n', [PAGE]: page({}, '# Lake, changed\n') }),
    [],
  )
})

test('com --base, mudar só o que a página não cobre não avisa', () => {
  assert.deepEqual(warningsAfter({ 'apps/c/outside.ts': 'new\n' }), [])
})

test('com --base, o nome de um arquivo não abre outro comando do GitHub Actions', () => {
  assert.deepEqual(warningsAfter({ [`${CODE}a%\r\n::error::x.ts`]: '' }), [
    warning(`${CODE}a%25%0D%0A::error::x.ts`),
  ])
})
