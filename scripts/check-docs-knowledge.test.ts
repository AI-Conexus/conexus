import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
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

/** The index the generator writes: its header, the module sections given and the fixed ones. */
function index(sections: Record<string, string[]>): string {
  const fixed = ['Decisions', 'Rules', 'Reference', 'Product', 'Not documented yet']
  const modules = Object.keys(sections).filter((title) => !fixed.includes(title))
  const blocks = [...modules, ...fixed].map((title) =>
    [`## ${title}`, ...(sections[title] ?? [])].join('\n'),
  )
  const header = [
    '# Conexus',
    '> Each link is a path from the repository root; on the site it is `https://dev.conexus.fun<path>`.',
  ]
  return `${[...header, ...blocks].join('\n\n')}\n`
}

const TREE: Record<string, string> = {
  ...STACK_TREE,
  'docs/reference/stack.md': stack('fastify', 'yaml', ...OTHER),
  'apps/c/package.json': JSON.stringify({ name: '@conexus/c' }),
  [`${CODE}public.ts`]: '',
  [PAGE]: page(),
  'site/published.json': '["packages/*/README.md"]',
  [INDEX]: index({
    data: ['- [Lake](/knowledge/data/lake.md): The lake on AWS.'],
    'Not documented yet': ['- @conexus/c', '- @x/a', '- @x/b'],
  }),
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

const STALE = `knowledge-index-stale: ${INDEX}: run pnpm run knowledge`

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
  const run = check({
    'packages/a/README.md': '# A\n',
    'site/published.json': TREE['site/published.json'] ?? '',
  })
  assert.equal(run.status, 1, run.stdout)
  assert.equal(run.stderr, `${STALE}\n`)
})

function generate(dir: string) {
  return spawnSync('node', [GENERATOR, dir], { encoding: 'utf8', timeout: 120_000 })
}

test('o índice agrupa por módulo, na ordem de Docs, e depois decisões, regras, referência e produto', () => {
  const dir = plant({
    'knowledge/AGENTS.md': '# Knowledge\n',
    'knowledge/apps/builder.md': page({ title: 'title: Builder' }),
    'knowledge/start/index.md': page({ title: 'title: Start' }),
    'knowledge/connectors/kit.md': page({ title: 'title: Kit' }),
    'knowledge/connectors/calls.md': page({ title: 'title: Calls' }),
    'docs/how-to/mail.md': '# Mail\n',
    'docs/decisions/platform/0001-x.md': '# 0001. X\n\nStatus: Superseded by [0002]\n',
    'docs/guides/code.md': '# Code guide\n',
    'docs/architecture.md': '# Architecture\n',
    'docs/reference/stack.md': '# Stack\n',
    'packages/b/README.md': '\n# Package B [beta]\n\nText.\n',
    'packages/a/README.md': 'Package A\n',
    'VISION.md': '# Vision\n',
    'docs/product/conceito.md': '---\ntitle: x\n---\n\n# Conceito\n',
    'docs/product/telas.md': '# Telas\n',
    // Another order than the repository's, so the index can only have read it from here.
    'site/modules.json': JSON.stringify([
      { folder: 'apps', label: 'Apps e Construtor' },
      { folder: 'start', label: 'Começar' },
      { folder: 'connectors', label: 'Conectores' },
    ]),
    'site/published.json': JSON.stringify([
      'VISION.md',
      'docs/architecture.md',
      'docs/product/{conceito,mapa}.md',
      'docs/how-to/*.md',
      'docs/guides/*.md',
      'docs/decisions/**/*.md',
      'docs/reference/*.md',
      'knowledge/*/**/*.md',
      'packages/*/README.md',
    ]),
  })
  function entry(title: string, path: string): string {
    return `- [${title}](/${path}): The lake on AWS.`
  }
  const expected = [
    '# Conexus',
    '> Each link is a path from the repository root; on the site it is `https://dev.conexus.fun<path>`.',
    ['## Apps e Construtor', entry('Builder', 'knowledge/apps/builder.md')].join('\n'),
    ['## Começar', entry('Start', 'knowledge/start/index.md')].join('\n'),
    [
      '## Conectores',
      entry('Calls', 'knowledge/connectors/calls.md'),
      entry('Kit', 'knowledge/connectors/kit.md'),
    ].join('\n'),
    '## Como fazer\n- [Mail](/docs/how-to/mail.md)',
    '## Decisions\n- [0001 X](/docs/decisions/platform/0001-x.md): Superseded by [0002]',
    '## Rules\n- [Architecture](/docs/architecture.md)\n- [Code guide](/docs/guides/code.md)',
    [
      '## Reference',
      '- [Stack](/docs/reference/stack.md)',
      '- [Package A](/packages/a/README.md)',
      '- [Package B \\[beta\\]](/packages/b/README.md)',
    ].join('\n'),
    '## Product\n- [Vision](/VISION.md)\n- [Conceito](/docs/product/conceito.md)',
    '## Not documented yet',
  ].join('\n\n')
  for (const _ of [1, 2]) {
    const run = generate(dir)
    assert.equal(run.status, 0, run.stderr)
    assert.equal(readFileSync(join(dir, INDEX), 'utf8'), `${expected}\n`)
  }
})

test('um assunto sem página entra na lista e sai quando a página o cobre', () => {
  const tree = {
    'package.json': JSON.stringify({ name: 'raiz' }),
    'pnpm-workspace.yaml': 'packages:\n  - apps/*\n  - packages/*\n',
    'apps/server/package.json': JSON.stringify({ name: '@conexus/server' }),
    'apps/server/src/hub/lake/public.ts': '',
    'apps/server/src/hub/data/public.ts': '',
    'apps/web/src/hub/data/public.ts': '',
    'packages/kit/package.json': JSON.stringify({ name: '@conexus/kit' }),
    'site/published.json': '[]',
  }
  function missing(files: Record<string, string>): string | undefined {
    const dir = plant(files)
    const run = generate(dir)
    assert.equal(run.status, 0, run.stderr)
    return readFileSync(join(dir, INDEX), 'utf8').split('## Not documented yet')[1]
  }
  assert.equal(
    missing(tree),
    '\n- apps/server/src/hub/data\n- apps/server/src/hub/lake\n- apps/web/src/hub/data\n- @conexus/kit\n- @conexus/server\n',
  )
  const covering = page({
    code: 'code: [apps/server/src/hub/lake/public.ts, apps/web/src/hub, packages/kit/]',
  })
  assert.equal(missing({ ...tree, [PAGE]: covering }), '\n- apps/server/src/hub/data\n')
})

test('o colchete e a barra invertida de um título não quebram o link do índice', () => {
  const dir = plant({ ...TREE, [PAGE]: page({ title: "title: 'A ] b [ c \\'" }) })
  assert.equal(generate(dir).status, 0)
  assert.ok(
    readFileSync(join(dir, INDEX), 'utf8').includes(
      '- [A \\] b \\[ c \\\\](/knowledge/data/lake.md): The lake on AWS.\n',
    ),
  )
})

test('sem nenhuma página, nem a pasta, o gerador a cria só com as seções fixas', () => {
  const dir = plant({ 'site/published.json': '[]' })
  assert.equal(generate(dir).status, 0)
  assert.equal(readFileSync(join(dir, INDEX), 'utf8'), index({}))
})

test('o gerador recusa a página sem um campo e não escreve o índice', () => {
  const dir = plant({ [PAGE]: page({ title: '' }) })
  const run = generate(dir)
  assert.equal(run.status, 1)
  assert.equal(run.stderr, `knowledge-frontmatter: ${PAGE}: title\n`)
  assert.equal(existsSync(join(dir, INDEX)), false)
})
