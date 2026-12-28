// The tree and the index the knowledge tests plant; both test files of knowledge-index.ts read them.
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { OTHER, STACK_TREE, stack } from './test-check-docs.ts'

export const GENERATOR = resolve(import.meta.dirname, 'knowledge-index.ts')
export const PAGE = 'docs/explanation/data/lake.md'
export const INDEX = 'docs/llms.txt'
export const CODE = 'apps/server/src/modules/lakehouse/provisioning/'

export const FIELDS = {
  title: 'title: Lake',
  description: 'description: The lake on AWS.',
  packages: 'packages: ["@conexus/c"]',
  code: `code: [${CODE}]`,
}

export function page(changes: Partial<typeof FIELDS> = {}, body = '# Lake\n'): string {
  return ['---', ...Object.values({ ...FIELDS, ...changes }), '---', '', body].join('\n')
}

export const REPOSITORY_SECTION = 'In the repository, not on the site'
/** What the clean tree keeps off the site. */
export const CLEAN_REPOSITORY = [
  '- [Code](/docs/rules/code.md): A planted page.',
  '- [Instructions](/AGENTS.md)',
]

/** The index the generator writes: its header, the module sections given and the fixed ones. */
export function index(sections: Record<string, string[]>): string {
  const fixed = [
    'Decisions',
    'Rules',
    'Reference',
    'Product',
    REPOSITORY_SECTION,
    'Not documented yet',
  ]
  const modules = Object.keys(sections).filter((title) => !fixed.includes(title))
  const blocks = [...modules, ...fixed].map((title) =>
    [`## ${title}`, ...(sections[title] ?? [])].join('\n'),
  )
  const header = [
    '# Conexus',
    `> Each link is a path from the repository root; on the site it is \`https://dev.conexus.fun<path>\`. The links under "${REPOSITORY_SECTION}" are read in the repository.`,
  ]
  return `${[...header, ...blocks].join('\n\n')}\n`
}

export const TREE: Record<string, string> = {
  ...STACK_TREE,
  'docs/reference/stack.md': stack('fastify', 'yaml', ...OTHER),
  'apps/c/package.json': JSON.stringify({ name: '@conexus/c' }),
  [`${CODE}index.ts`]: '',
  [PAGE]: page(),
  'site/published.json': '["packages/*/README.md"]',
  [INDEX]: index({
    data: ['- [Lake](/docs/explanation/data/lake.md): The lake on AWS.'],
    [REPOSITORY_SECTION]: [
      '- [Stack](/docs/reference/stack.md): A planted page.',
      '- [Code](/docs/rules/code.md): A planted page.',
      '- [Instructions](/AGENTS.md)',
    ],
    'Not documented yet': ['- @conexus/c', '- @x/a', '- @x/b'],
  }),
}

export function generate(dir: string) {
  return spawnSync('node', [GENERATOR, dir], { encoding: 'utf8', timeout: 120_000 })
}
