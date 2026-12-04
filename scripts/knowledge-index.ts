// Writes knowledge/llms.txt (the format of llmstxt.org): the pages of knowledge/ by module, the
// documents site/published.json publishes, and the subjects no page covers. check-docs.ts reads the
// same way and refuses a stale index.
import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parse } from 'yaml'
import { z } from 'zod'
import { splitFrontmatter } from './check-docs-method.ts'
import { workspaces } from './check-docs-stack.ts'

export const KNOWLEDGE_INDEX = 'knowledge/llms.txt'
/** The globs of what the site shows, from the repository root; the site reads the same file. */
export const PUBLISHED = 'site/published.json'
const HEADER = [
  '# Conexus',
  '> Each link is a path from the repository root; on the site it is `https://dev.conexus.fun<path>`.',
]
/** The sections of the published documents that are not pages of knowledge/, in the index's order. */
const DOCUMENTS: readonly (readonly [string, RegExp])[] = [
  ['Como fazer', /^docs\/how-to\//],
  ['Decisions', /^docs\/decisions\//],
  ['Rules', /^docs\/(architecture\.md$|guides\/)/],
  ['Reference', /^(docs\/reference|packages)\//],
  ['Product', /^(VISION\.md$|docs\/product\/)/],
]
/** The folder's writing rules, not a page. */
const MAP = 'knowledge/AGENTS.md'

const OneLine = z.string().trim().min(1).regex(/^.*$/)

const KnowledgePage = z.object({
  title: OneLine,
  description: OneLine,
  packages: z.array(z.string().regex(/^@conexus\//)).min(1),
  code: z.array(z.string().min(1)).min(1),
})

type Page = { path: string; page: z.infer<typeof KnowledgePage> }

const Modules = z.array(
  z.object({ folder: z.string(), label: z.string(), decisions: z.boolean().default(true) }),
)

/** The module folders in the order of the Docs sidebar, with the names it shows; the site reads the same file. */
export function modules(root: string): z.infer<typeof Modules> {
  return Modules.parse(JSON.parse(readFileSync(join(root, 'site/modules.json'), 'utf8')))
}

function frontmatter(path: string, text: string): Page | string[] {
  let fields: unknown
  try {
    fields = parse(splitFrontmatter(text).header) ?? {}
  } catch {
    return ['yaml']
  }
  const parsed = KnowledgePage.safeParse(fields)
  if (parsed.success) return { path, page: parsed.data }
  return [...new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? 'yaml')))]
}

function found(root: string, pattern: string): string[] {
  return globSync(pattern, { cwd: root }).sort()
}

/** The pages in path order, and one line for each field a page lacks. */
export function knowledgePages(root: string): { pages: Page[]; problems: string[] } {
  const pages: Page[] = []
  const problems: string[] = []
  for (const path of found(root, 'knowledge/**/*.md')) {
    if (path === MAP) continue
    const read = frontmatter(path, readFileSync(join(root, path), 'utf8'))
    if (Array.isArray(read)) {
      problems.push(...read.map((field) => `knowledge-frontmatter: ${path}: ${field}`))
    } else pages.push(read)
  }
  return { pages, problems }
}

/** Whether the path a page's `code` names, a file or a folder, is or holds the file. */
export function covers(code: string, file: string): boolean {
  return file === code || file.startsWith(code.endsWith('/') ? code : `${code}/`)
}

/** A list line linking the file by its path from the root, with what follows the link, if any. */
function entry(title: string, path: string, after?: string): string {
  const escaped = title.replace(/[[\]\\]/g, '\\$&')
  return `- [${escaped}](/${path})${after === undefined ? '' : `: ${after}`}`
}

function moduleSections(root: string, pages: readonly Page[]): [string, string[]][] {
  const listed = modules(root)
  const labels = new Map(listed.map(({ folder, label }) => [folder, label]))
  const folders = new Map<string, string[]>(listed.map(({ folder }) => [folder, []]))
  for (const { path, page } of pages) {
    const folder = path.split('/')[1] ?? ''
    const lines = folders.get(folder) ?? []
    lines.push(entry(page.title, path, page.description))
    folders.set(folder, lines)
  }
  return [...folders]
    .filter(([, lines]) => lines.length > 0)
    .map(([folder, lines]) => [labels.get(folder) ?? folder, lines])
}

/** A document's line: its first line is the title; a decision adds its Status: line. */
function documentEntry(root: string, path: string): string {
  const lines = splitFrontmatter(readFileSync(join(root, path), 'utf8')).body.split('\n')
  const written = lines.filter((line) => line.trim() !== '')
  const title = (written[0] ?? path).replace(/^#+/, '').trim()
  if (!path.startsWith('docs/decisions/')) return entry(title, path)
  const status = written[1]?.match(/^Status: (.+)$/)?.[1]
  return entry(title.replace(/^(\d{4})\. /, '$1 '), path, status)
}

function documentSections(root: string): [string, string[]][] {
  const list = readFileSync(join(root, PUBLISHED), 'utf8')
  const globs = z.array(z.string()).parse(JSON.parse(list))
  const published = globs.flatMap((pattern) => found(root, pattern))
  return DOCUMENTS.map(([title, pattern]) => [
    title,
    published.filter((path) => pattern.test(path)).map((path) => documentEntry(root, path)),
  ])
}

/** Each folder with a public.ts and each workspace package that no page's `code` reaches into. */
function undocumented(root: string, pages: readonly Page[]): string[] {
  const code = pages.flatMap(({ page }) => page.code)
  // A path in code reaches a subject when it holds the subject's folder or lies inside it.
  function covered(folder: string): boolean {
    return code.some((path) => covers(path, folder) || covers(folder, path))
  }
  const folders = found(root, 'apps/{server,web}/src/**/public.ts').map(dirname)
  const packages = workspaces(root).sort((a, b) => a.name.localeCompare(b.name))
  return [
    ...folders.filter((folder) => !covered(folder)),
    ...packages.filter(({ folder }) => !covered(folder)).map(({ name }) => name),
  ].map((subject) => `- ${subject}`)
}

export function knowledgeIndex(root: string, pages: readonly Page[]): string {
  const fixed = documentSections(root).filter(
    ([title, lines]) => title !== 'Como fazer' || lines.length > 0,
  )
  const sections = [
    ...moduleSections(root, pages),
    ...fixed,
    ['Not documented yet', undocumented(root, pages)] as const,
  ]
  const blocks = sections.map(([title, lines]) => [`## ${title}`, ...lines].join('\n'))
  return `${[...HEADER, ...blocks].join('\n\n')}\n`
}

if (import.meta.main) {
  const root = resolve(process.argv[2] ?? '.')
  const { pages, problems } = knowledgePages(root)
  if (problems.length > 0) {
    console.error(problems.join('\n'))
    process.exit(1)
  }
  const index = join(root, KNOWLEDGE_INDEX)
  mkdirSync(dirname(index), { recursive: true })
  writeFileSync(index, knowledgeIndex(root, pages))
  console.log(`knowledge-index: ${pages.length} pages in ${KNOWLEDGE_INDEX}`)
}
