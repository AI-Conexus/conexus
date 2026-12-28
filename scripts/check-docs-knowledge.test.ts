import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { check, plant, removeChecked } from './test-check-docs.ts'
import {
  CODE,
  FIELDS,
  generate,
  INDEX,
  PAGE,
  page,
  REPOSITORY_SECTION,
  TREE,
} from './test-knowledge.ts'

after(removeChecked)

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
  accepted({
    [PAGE]: page({
      code: `code: [${CODE}index.ts, apps/server/src/modules/lakehouse/provisioning]`,
    }),
  })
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
  'apps/server/src/modules/sumiu/',
  'apps/server/src/modules/lak',
  `${CODE}index.ts/`,
  'modules/lakehouse/provisioning/index.ts',
  './apps/server/src/modules/lakehouse/provisioning/',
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
  refused({ 'docs/explanation/data/copies.md': page() }, STALE)
})

test('recusa knowledge-index-stale: páginas sem índice', () => {
  const { [INDEX]: _, ...withoutIndex } = TREE
  const run = check(withoutIndex)
  assert.equal(run.status, 1)
  assert.equal(run.stderr, `${STALE}\n`)
})

const NEW_PACKAGE: Record<string, string> = {
  'packages/a/README.md': '# A\n',
  'packages/a/package.json': JSON.stringify({ name: '@x/p', description: 'The A package.' }),
}

test('recusa knowledge-index-stale: um README de pacote novo', () => {
  refused(NEW_PACKAGE, STALE)
})

test('recusa knowledge-index-stale: um README de pacote, sem página nem índice', () => {
  const run = check({ ...NEW_PACKAGE, 'site/published.json': TREE['site/published.json'] ?? '' })
  assert.equal(run.status, 1, run.stdout)
  assert.equal(run.stderr, `${STALE}\n`)
})

/** The index the generator writes over a planted tree. */
function generated(changes: Record<string, string>): string {
  const dir = plant(changes)
  const run = generate(dir)
  assert.equal(run.status, 0, run.stderr)
  return readFileSync(join(dir, INDEX), 'utf8')
}

test('a published how-to prints its description', () => {
  const written = generated({
    'site/published.json': '["docs/how-to/*.md"]',
    'docs/how-to/mail.md': '---\ndescription: Set up the mail of the Hub.\n---\n# Set up mail\n',
  })
  assert.ok(
    written.includes(
      '## How-to\n- [Set up mail](/docs/how-to/mail.md): Set up the mail of the Hub.\n',
    ),
    written,
  )
})

test('the start documents open the Start section, before the pages of docs/explanation/start', () => {
  const written = generated({
    'site/published.json': '["docs/start.md", "docs/glossary.md"]',
    'docs/start.md': '---\ndescription: Where to begin.\n---\n# Start here\n',
    'docs/glossary.md': '---\ndescription: The words.\n---\n# Glossary\n',
    'docs/explanation/start/run.md': page({ title: 'title: How to run it' }),
  })
  assert.equal(written.split('\n## Start\n').length, 2, written)
  assert.ok(
    written.includes(
      [
        '## Start',
        '- [Start here](/docs/start.md): Where to begin.',
        '- [Glossary](/docs/glossary.md): The words.',
        '- [How to run it](/docs/explanation/start/run.md): The lake on AWS.',
        '',
      ].join('\n'),
    ),
    written,
  )
})

test('a package README prints its package.json description', () => {
  const written = generated({
    ...NEW_PACKAGE,
    'site/published.json': '["packages/*/README.md"]',
  })
  assert.ok(written.includes('- [A](/packages/a/README.md): The A package.\n'), written)
})

test('an unpublished docs file is listed in the repository section', () => {
  const roadmap = { 'docs/roadmap.md': '---\ndescription: The direction.\n---\n# Roadmap\n' }
  const written = generated({
    ...roadmap,
    'README.md': '# Conexus\n',
    'DESIGN.md': '---\nname: x\ndescription: The looks.\n---\n# Design system\n',
    'site/published.json': '[]',
  })
  const section = written.split(`## ${REPOSITORY_SECTION}\n`)[1]?.split('\n\n')[0]
  assert.deepEqual(section?.split('\n'), [
    '- [Roadmap](/docs/roadmap.md): The direction.',
    '- [Code](/docs/rules/code.md): A planted page.',
    '- [Instructions](/AGENTS.md)',
    '- [Conexus](/README.md)',
    '- [Design system](/DESIGN.md): The looks.',
  ])
  refused(roadmap, STALE)
})

test('the generator stops before writing when a description is missing', () => {
  const dir = plant({ 'docs/how-to/x.md': '# X\n' })
  const run = generate(dir)
  assert.equal(run.status, 1)
  assert.equal(run.stderr, 'description-missing: docs/how-to/x.md: has no one-line description\n')
  assert.equal(existsSync(join(dir, INDEX)), false)
})
