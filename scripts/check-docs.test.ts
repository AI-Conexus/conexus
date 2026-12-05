import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { check, described, removeChecked } from './test-check-docs.ts'

after(removeChecked)

function words(count: number): string {
  return 'word '.repeat(count)
}

test('aceita uma árvore limpa', () => {
  const run = check({})
  assert.equal(run.status, 0, run.stderr)
})

function skill(description: string, body: string): Record<string, string> {
  return {
    '.agents/skills/a/SKILL.md': `---\nname: a\ndescription: ${description}\n---\n${body}`,
  }
}

test('aceita o corpo de SKILL.md com 1.000 palavras, sem contar o cabeçalho', () => {
  const run = check(skill(words(50), words(1000)))
  assert.equal(run.status, 0, run.stderr)
})

test('a link from the repository root resolves', () => {
  const fine = check({ 'docs/guides/code.md': described('- **C1.** See [the map](/AGENTS.md).\n') })
  assert.equal(fine.status, 0, fine.stderr)
  const broken = check({ 'docs/guides/code.md': described('- **C1.** See [gone](/gone.md).\n') })
  assert.equal(broken.status, 1)
  assert.match(broken.stderr, /^broken-link: docs\/guides\/code\.md: \/gone\.md$/m)
})

test('a document in docs/ without a description is refused', () => {
  const run = check({ 'docs/how-to/x.md': '# X\n' })
  assert.equal(run.status, 1, run.stdout)
  assert.equal(run.stderr, 'description-missing: docs/how-to/x.md: has no one-line description\n')
})

test('a document whose front matter is not YAML is refused as undescribed', () => {
  const run = check({ 'docs/how-to/x.md': '---\ndescription: A page.\nbroken: [\n---\n\n# X\n' })
  assert.equal(run.status, 1, run.stdout)
  assert.equal(run.stderr, 'description-missing: docs/how-to/x.md: has no one-line description\n')
})

test('a published document outside docs/ without a description is refused', () => {
  const run = check({ 'site/published.json': '["VISION.md"]', 'VISION.md': '# Vision\n' })
  assert.equal(run.status, 1, run.stdout)
  assert.equal(run.stderr, 'description-missing: VISION.md: has no one-line description\n')
})

test('a decision record needs no description', () => {
  const run = check(decisions({ 'platform/0001-x.md': record('Accepted', 'X.') }))
  assert.equal(run.status, 0, run.stderr)
})

test('the front matter of a docs file is not counted', () => {
  const full = check({ 'docs/how-to/x.md': described(words(800)) })
  assert.equal(full.status, 0, full.stderr)
  const over = check({ 'docs/how-to/x.md': described(words(801)) })
  assert.equal(over.status, 1, over.stdout)
  assert.equal(over.stderr, 'document-too-long: docs/how-to/x.md: 801 words, the ceiling is 800\n')
})

test('the front matter of a knowledge page is counted', () => {
  const header =
    '---\ntitle: X\ndescription: Y.\npackages: ["@conexus/c"]\ncode: [AGENTS.md]\n---\n'
  const run = check({ 'knowledge/data/x.md': header + words(1500) })
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /^document-too-long: knowledge\/data\/x\.md: /m)
})

test('an undefined X rule is refused', () => {
  const run = check({ 'docs/guides/code.md': described('- **C1.** A rule. See X99.\n') })
  assert.equal(run.status, 1, run.stdout)
  assert.equal(run.stderr, 'rule-missing: docs/guides/code.md: X99 is cited and defined nowhere\n')
})

test('an X rule defined in the documentation guide resolves', () => {
  const run = check({
    'docs/guides/docs.md': described('- **X1.** A rule of pages.\n'),
    'AGENTS.md': 'Obey X1.\n',
  })
  assert.equal(run.status, 0, run.stderr)
})

test('uma regra citada e definida só em .agents/references passa', () => {
  const run = check({
    '.agents/references/delivery.md': '- **L1.** A rule.\n',
    'docs/guides/code.md': described('- **C1.** A rule. See L1.\n'),
  })
  assert.equal(run.status, 0, run.stderr)
})

test('um arquivo de .agents/skills passa sem description', () => {
  const run = check({ '.agents/skills/a/SKILL.md': '---\nname: a\ndescription: x\n---\nBody.\n' })
  assert.equal(run.status, 0, run.stderr)
})

function record(status: string | undefined, rest: string): string {
  return `# 0001. X\n\n${status === undefined ? '' : `Status: ${status}\n\n`}${rest}\n`
}

/** A tree with decision records. */
function decisions(records: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(records).map(([name, text]) => [`docs/decisions/${name}`, text]),
  )
}

test('decisão em subpasta tem teto e linha de Status', () => {
  const run = check(
    decisions({
      'access/0001-x.md': record('Accepted', words(351)),
      'apps/0002-y.md': record(undefined, '## Context'),
      'platform/0003-z.md': record('Superseded by [0004]', 'Z.'),
      'apps/0004-w.md': record('Accepted', 'W.'),
    }),
  )
  assert.equal(run.status, 1, run.stdout)
  assert.deepEqual(run.stderr.trim().split('\n').sort(), [
    'decision-without-status: docs/decisions/apps/0002-y.md: line 3 is not a Status: line',
    'document-too-long: docs/decisions/access/0001-x.md: 354 words, the ceiling is 350',
  ])
})

test('uma decisão na raiz ou numa pasta que não é módulo é recusada', () => {
  const run = check(
    decisions({
      '0001-x.md': record('Accepted', 'X.'),
      'start/0002-y.md': record('Accepted', 'Y.'),
      'other/0003-z.md': record('Accepted', 'Z.'),
      'access/deep/0004-w.md': record('Accepted', 'W.'),
      'access/0005-v.md': record('Accepted', 'V.'),
    }),
  )
  assert.equal(run.status, 1, run.stdout)
  assert.deepEqual(
    run.stderr.trim().split('\n').sort(),
    ['0001-x.md', 'access/deep/0004-w.md', 'other/0003-z.md', 'start/0002-y.md'].map(
      (file) => `decision-outside-module: docs/decisions/${file}: not in a module folder`,
    ),
  )
})

const REFUSALS: [string, Record<string, string>][] = [
  ['document-too-long', { ...decisions({ 'platform/0001-x.md': record('Accepted', words(351)) }) }],
  ['document-too-long', { 'VISION.md': words(1626) }],
  ['document-too-long', skill('x', words(1001))],
  ['broken-link', { 'AGENTS.md': 'See [gone](docs/gone.md).\n' }],
  ['broken-link', { 'AGENTS.md': 'See [gone][target].\n\n[target]: docs/gone.md\n' }],
  ['broken-fragment', { 'AGENTS.md': '# Title\n\nSee [up](#nowhere).\n' }],
  ['broken-fragment', { 'AGENTS.md': 'See [code](docs/guides/code.md#nowhere).\n' }],
  ['broken-fragment', { 'AGENTS.md': 'See [code][c].\n\n[c]: docs/guides/code.md#nowhere\n' }],
  [
    'broken-fragment',
    {
      'docs/guides/code.md': described('- **C1.** A rule.\n\nHeading\n=======\n'),
      'AGENTS.md': '[x](docs/guides/code.md#heading-1)\n',
    },
  ],
  ['rule-defined-twice', { 'docs/guides/web.md': described('- **C1.** Again.\n') }],
  ['rule-missing', { 'AGENTS.md': 'Obey C9.\n' }],
  ['retired-name', { 'AGENTS.md': 'Run the wave.\n' }],
  [
    'skill-name-differs-from-folder',
    {
      '.agents/skills/a/SKILL.md': '---\nname: b\ndescription: x\n---\nBody.\n',
    },
  ],
  ['decision-without-status', decisions({ 'platform/0001-x.md': record(undefined, '## Context') })],
  ['decision-without-status', decisions({ 'platform/0001-x.md': record('Maybe', '## Context') })],
  [
    'decision-without-status',
    decisions({ 'platform/0001-x.md': '# 0001. X\n\n## Context\n\nStatus: Accepted\n' }),
  ],
  [
    'decision-successor-missing',
    decisions({
      'platform/0001-x.md': record('Superseded by [9999]', '## State\n\nSuperseded by [9999].'),
    }),
  ],
  [
    'decision-status-differs',
    decisions({
      'platform/0001-x.md': record('Superseded by [0002]', '## State\n\nSuperseded by [0003].'),
      'platform/0002-y.md': record('Accepted', 'Y.'),
      'platform/0003-z.md': record('Accepted', 'Z.'),
    }),
  ],
  [
    'decision-status-differs',
    decisions({
      'platform/0001-x.md': record('Accepted', '## State\n\nSuperseded by [0002].'),
      'platform/0002-y.md': record('Accepted', 'Y.'),
    }),
  ],
  [
    'rule-defined-twice',
    {
      '.agents/references/delivery.md': '- **C1.** A rule.\n',
    },
  ],
  [
    'rule-sentence-twice',
    {
      '.agents/references/delivery.md':
        '- **L1.** A rule says the same thing twice. Founder, 2026-10-16.\n',
      'docs/guides/web.md': described(
        '- **W1.** Another rule.\n  A rule says the same thing\n  twice. [review]\n',
      ),
    },
  ],
  [
    'rule-sentence-twice',
    {
      'docs/guides/code.md': described(
        '- **C1.** A rule says the same thing twice. Founder, 2026-10-16.\n',
      ),
      'docs/guides/web.md': described(
        '- **W1.** Another rule.\n  A rule says the same thing\n  twice. [review]\n',
      ),
    },
  ],
]

const STATUSES = [
  'Accepted',
  'Proposed',
  'Superseded by [0002]',
  'Accepted (a part); Proposed (the rest)',
]
for (const status of STATUSES) {
  test(`aceita o registro com Status: ${status}`, () => {
    const run = check(
      decisions({
        'platform/0001-x.md': record(
          status,
          status.startsWith('Superseded') ? 'Superseded by [0002].' : '',
        ),
        'platform/0002-y.md': record('Accepted', 'Y.'),
      }),
    )
    assert.equal(run.status, 0, run.stderr)
  })
}

test('a linha Status: não conta no teto de 350 palavras do registro', () => {
  // The heading is 3 words and the Status line 2; 347 more make 350 without the line, 352 with it.
  const run = check(decisions({ 'platform/0001-x.md': record('Accepted', words(347)) }))
  assert.equal(run.status, 0, run.stderr)
})

test('o teto de 350 palavras do registro ainda recusa uma palavra a mais', () => {
  const run = check(decisions({ 'platform/0001-x.md': record('Accepted', words(348)) }))
  assert.equal(run.status, 1)
  assert.match(run.stderr, /^document-too-long: /m)
})

for (const [name, changes] of REFUSALS) {
  test(`recusa ${name}`, () => {
    const run = check(changes)
    assert.equal(run.status, 1)
    assert.match(run.stderr, new RegExp(`^${name}: `, 'm'))
  })
}
