import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { check, removeChecked } from './test-check-docs.ts'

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
    'docs/index.md': '- [code](guides/code.md): rules.\n- [a](../.agents/skills/a/SKILL.md): a.\n',
    '.agents/skills/a/SKILL.md': `---\nname: a\ndescription: ${description}\n---\n${body}`,
  }
}

test('aceita o corpo de SKILL.md com 1.000 palavras, sem contar o cabeçalho', () => {
  const run = check(skill(words(50), words(1000)))
  assert.equal(run.status, 0, run.stderr)
})

test('uma regra citada e definida só em .agents/references passa', () => {
  const run = check({
    '.agents/references/delivery.md': '- **L1.** A rule.\n',
    'docs/guides/code.md': '- **C1.** A rule. See L1.\n',
  })
  assert.equal(run.status, 0, run.stderr)
})

test('um arquivo de .agents/skills sem linha no índice passa', () => {
  const run = check({ '.agents/skills/a/SKILL.md': '---\nname: a\ndescription: x\n---\nBody.\n' })
  assert.equal(run.status, 0, run.stderr)
})

const DECISIONS_INDEX = '- [code](guides/code.md): rules.\n- [decisions](decisions/): records.\n'

function record(status: string | undefined, rest: string): string {
  return `# 0001. X\n\n${status === undefined ? '' : `Status: ${status}\n\n`}${rest}\n`
}

/** A tree with decision records, indexed by folder. */
function decisions(records: Record<string, string>): Record<string, string> {
  return {
    'docs/index.md': DECISIONS_INDEX,
    ...Object.fromEntries(
      Object.entries(records).map(([name, text]) => [`docs/decisions/${name}`, text]),
    ),
  }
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
  ['document-too-long', { 'VISION.md': words(1601) }],
  ['document-too-long', skill('x', words(1001))],
  ['broken-link', { 'AGENTS.md': 'See [gone](docs/gone.md).\n' }],
  ['broken-link', { 'AGENTS.md': 'See [gone][target].\n\n[target]: docs/gone.md\n' }],
  ['broken-fragment', { 'AGENTS.md': '# Title\n\nSee [up](#nowhere).\n' }],
  ['broken-fragment', { 'AGENTS.md': 'See [code](docs/guides/code.md#nowhere).\n' }],
  ['broken-fragment', { 'AGENTS.md': 'See [code][c].\n\n[c]: docs/guides/code.md#nowhere\n' }],
  [
    'broken-fragment',
    {
      'docs/guides/code.md': '- **C1.** A rule.\n\nHeading\n=======\n',
      'AGENTS.md': '[x](docs/guides/code.md#heading-1)\n',
    },
  ],
  ['not-in-index', { 'docs/guides/web.md': '- **W1.** A rule.\n' }],
  ['rule-defined-twice', { 'docs/guides/web.md': '- **C1.** Again.\n' }],
  ['rule-missing', { 'AGENTS.md': 'Obey C9.\n' }],
  ['retired-name', { 'AGENTS.md': 'Run the wave.\n' }],
  [
    'skill-name-differs-from-folder',
    {
      '.agents/skills/a/SKILL.md': '---\nname: b\ndescription: x\n---\nBody.\n',
      'docs/index.md':
        '- [code](guides/code.md): rules.\n- [a](../.agents/skills/a/SKILL.md): a.\n',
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
      'docs/guides/web.md':
        '- **W1.** Another rule.\n  A rule says the same thing\n  twice. [review]\n',
      'docs/index.md': '- [code](guides/code.md): rules.\n- [web](guides/web.md): rules.\n',
    },
  ],
  [
    'rule-sentence-twice',
    {
      'docs/guides/code.md': '- **C1.** A rule says the same thing twice. Founder, 2026-10-16.\n',
      'docs/guides/web.md':
        '- **W1.** Another rule.\n  A rule says the same thing\n  twice. [review]\n',
      'docs/index.md': '- [code](guides/code.md): rules.\n- [web](guides/web.md): rules.\n',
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

test('um link para fora do repositório não é conferido', () => {
  const run = check({ 'AGENTS.md': 'See [site](https://example.com/x).\n' })
  assert.equal(run.status, 0, run.stderr)
})

test('um link dentro de código não é conferido', () => {
  const run = check({ 'AGENTS.md': 'Write `[a](gone.md)` like this.\n' })
  assert.equal(run.status, 0, run.stderr)
})

test('um fragmento que nomeia um título passa, também com repetição, acento e link no título', () => {
  const run = check({
    'docs/guides/code.md':
      '- **C1.** A rule.\n\n## Os `contratos` do fundador\n\n## Ação\n\n## Ação\n\n## Ver [o guia](code.md)\n',
    'AGENTS.md': [
      '# Title',
      '',
      '[a](#title) [b](docs/guides/code.md#os-contratos-do-fundador) [c](docs/guides/code.md#ação)',
      '[d](docs/guides/code.md#ação-1) [e](docs/guides/code.md#ver-o-guia) [f](docs/index.md)',
      '',
      '[ref]: docs/guides/code.md#ação',
      '',
    ].join('\n'),
  })
  assert.equal(run.status, 0, run.stderr)
})

const HEADING_FORMS: [string, string, string][] = [
  ['ATX', '## Heading', 'heading'],
  ['Setext com =', 'Heading\n=======', 'heading'],
  ['Setext com -', 'Heading\n-------', 'heading'],
  ['Setext com ênfase e código', 'A `x_y` _Dois_\n---', 'a-x_y-dois'],
  ['ênfase com _', '## _Heading_', 'heading'],
  ['ênfase forte com __', '## __Heading__', 'heading'],
  ['sublinhado no meio da palavra', '## snake_case', 'snake_case'],
  ['sublinhado em código', '## `a_b_`', 'a_b_'],
]

for (const [form, heading, id] of HEADING_FORMS) {
  test(`um fragmento acha o título ${form}`, () => {
    const run = check({
      'docs/guides/code.md': `- **C1.** A rule.\n\n${heading}\n`,
      'AGENTS.md': `[x](docs/guides/code.md#${id})\n`,
    })
    assert.equal(run.status, 0, run.stderr)
  })
}

test('um --- que separa ou abre o arquivo não é título Setext', () => {
  const run = check({
    'docs/guides/code.md':
      '---\nname: x\n---\n- **C1.** A rule.\n\nText\n\n---\n\n```\ncode\n```\n---\n',
    'AGENTS.md':
      '[a](docs/guides/code.md#name-x) [b](docs/guides/code.md#text) [c](docs/guides/code.md#code)\n',
  })
  assert.equal(run.status, 1)
  assert.equal(run.stderr.match(/^broken-fragment: /gm)?.length, 3)
})

test('um fragmento em arquivo que não é Markdown ou em pasta não é conferido', () => {
  const run = check({
    'AGENTS.md': 'See [guides](docs/guides/#x) and [s](scripts/x.ts#anchor).\n',
    'scripts/x.ts': 'x\n',
  })
  assert.equal(run.status, 0, run.stderr)
})

test('um fragmento com % mal formado é broken-fragment, sem travar, e o título com % se acha sem ele', () => {
  const heading = { 'docs/guides/code.md': '- **C1.** A rule.\n\n## 50% off\n' }
  const bad = check({ ...heading, 'AGENTS.md': '[x](docs/guides/code.md#50%)\n' })
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /^broken-fragment: AGENTS\.md: docs\/guides\/code\.md#50%$/m)
  assert.doesNotMatch(bad.stderr, /URIError/)
  const good = check({ ...heading, 'AGENTS.md': '[x](docs/guides/code.md#50-off)\n' })
  assert.equal(good.status, 0, good.stderr)
})

for (const title of ['"t"', "'t'", '(t)']) {
  test(`um link com título ${title} é conferido`, () => {
    const broken = check({ 'AGENTS.md': `[a](gone.md ${title})\n` })
    assert.equal(broken.status, 1)
    assert.match(broken.stderr, /^broken-link: AGENTS\.md: gone\.md$/m)
    const fragment = check({ 'AGENTS.md': `[a](docs/guides/code.md#nope ${title})\n` })
    assert.match(fragment.stderr, /^broken-fragment: /m)
    const fine = check({ 'AGENTS.md': `[a](docs/index.md ${title})\n` })
    assert.equal(fine.status, 0, fine.stderr)
  })
}
