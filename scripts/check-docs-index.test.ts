// The index knowledge-index.ts writes: its sections, their order and what it refuses to write.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { described, plant, removeChecked } from './test-check-docs.ts'
import {
  CLEAN_REPOSITORY,
  generate,
  INDEX,
  index,
  PAGE,
  page,
  REPOSITORY_SECTION,
  TREE,
} from './test-knowledge.ts'

after(removeChecked)

/** A tree with one document of each section, in another module order than the repository's. */
const ORDERED: Record<string, string> = {
  'knowledge/AGENTS.md': '# Knowledge\n',
  'knowledge/apps/builder.md': page({ title: 'title: Builder' }),
  'knowledge/start/index.md': page({ title: 'title: Start' }),
  'knowledge/connectors/kit.md': page({ title: 'title: Kit' }),
  'knowledge/connectors/calls.md': page({ title: 'title: Calls' }),
  'docs/how-to/mail.md': described('# Mail\n'),
  'docs/decisions/platform/0001-x.md': '# 0001. X\n\nStatus: Superseded by [0002]\n',
  'docs/guides/code.md': described('# Code guide\n'),
  'docs/architecture.md': described('# Architecture\n'),
  'docs/reference/stack.md': described('# Stack\n'),
  'packages/b/README.md': '\n# Package B [beta]\n\nText.\n',
  'packages/b/package.json': JSON.stringify({ description: 'The B package.' }),
  'packages/a/README.md': 'Package A\n',
  'packages/a/package.json': JSON.stringify({ description: 'The A package.' }),
  'VISION.md': described('# Vision\n'),
  'docs/product/conceito.md': '---\ntitle: x\ndescription: The concept.\n---\n\n# Conceito\n',
  'docs/product/rascunho.md': described('# Rascunho\n'),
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
}

test('o índice agrupa por módulo, na ordem de Docs, e depois decisões, regras, referência e produto', () => {
  const dir = plant(ORDERED)
  function entry(title: string, path: string): string {
    return `- [${title}](/${path}): The lake on AWS.`
  }
  const expected = [
    '# Conexus',
    `> Each link is a path from the repository root; on the site it is \`https://dev.conexus.fun<path>\`. The links under "${REPOSITORY_SECTION}" are read in the repository.`,
    ['## Apps e Construtor', entry('Builder', 'knowledge/apps/builder.md')].join('\n'),
    ['## Começar', entry('Start', 'knowledge/start/index.md')].join('\n'),
    [
      '## Conectores',
      entry('Calls', 'knowledge/connectors/calls.md'),
      entry('Kit', 'knowledge/connectors/kit.md'),
    ].join('\n'),
    '## How-to\n- [Mail](/docs/how-to/mail.md): A planted page.',
    '## Decisions\n- [0001 X](/docs/decisions/platform/0001-x.md): Superseded by [0002]',
    '## Rules\n- [Architecture](/docs/architecture.md): A planted page.\n- [Code guide](/docs/guides/code.md): A planted page.',
    [
      '## Reference',
      '- [Stack](/docs/reference/stack.md): A planted page.',
      '- [Package A](/packages/a/README.md): The A package.',
      '- [Package B \\[beta\\]](/packages/b/README.md): The B package.',
    ].join('\n'),
    '## Product\n- [Vision](/VISION.md): A planted page.\n- [Conceito](/docs/product/conceito.md): The concept.',
    [
      `## ${REPOSITORY_SECTION}`,
      '- [Rascunho](/docs/product/rascunho.md): A planted page.',
      '- [Instructions](/AGENTS.md)',
    ].join('\n'),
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
    'apps/server/src/modules/lakehouse/provisioning/index.ts': '',
    'apps/server/src/modules/data/index.ts': '',
    'apps/web/src/features/data/api/queries.ts': '',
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
    '\n- apps/server/src/modules/data\n- apps/server/src/modules/lakehouse/provisioning\n- apps/web/src/features/data\n- @conexus/kit\n- @conexus/server\n',
  )
  const covering = page({
    code: 'code: [apps/server/src/modules/lakehouse/provisioning/index.ts, apps/web/src/features, packages/kit/]',
  })
  assert.equal(missing({ ...tree, [PAGE]: covering }), '\n- apps/server/src/modules/data\n')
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
  assert.equal(
    readFileSync(join(dir, INDEX), 'utf8'),
    index({ [REPOSITORY_SECTION]: CLEAN_REPOSITORY }),
  )
})

test('o gerador recusa a página sem um campo e não escreve o índice', () => {
  const dir = plant({ [PAGE]: page({ title: '' }) })
  const run = generate(dir)
  assert.equal(run.status, 1)
  assert.equal(run.stderr, `knowledge-frontmatter: ${PAGE}: title\n`)
  assert.equal(existsSync(join(dir, INDEX)), false)
})
