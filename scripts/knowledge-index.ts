// Writes knowledge/llms.txt (the format of llmstxt.org): the pages of knowledge/ by module, the
// documents site/published.json publishes, and the subjects no page covers. Before it, writes the
// page of the workspaces from their package.json files. check-docs.ts reads the same way and refuses
// either one when stale.
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, matchesGlob, resolve } from 'node:path'
import { parse } from 'yaml'
import { z } from 'zod'
import { splitFrontmatter } from './check-docs-method.ts'
import { workspaces } from './check-docs-stack.ts'

export const KNOWLEDGE_INDEX = 'knowledge/llms.txt'
/** The globs of what the site shows, from the repository root; the site reads the same file. */
export const PUBLISHED = 'site/published.json'
export const PACKAGES_PAGE = 'docs/reference/packages.md'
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

function publishedGlobs(root: string): string[] {
  return z.array(z.string()).parse(JSON.parse(readFileSync(join(root, PUBLISHED), 'utf8')))
}

const Manifest = z.object({
  description: OneLine,
  exports: z.record(z.string(), z.unknown()).default({}),
})

function packageRow(
  root: string,
  name: string,
  folder: string,
  manifest: z.infer<typeof Manifest>,
) {
  const readme = `${folder}/README.md`
  const link = existsSync(join(root, readme)) ? ` ([README](../../${readme}))` : ''
  const doors = Object.keys(manifest.exports).map((door) => `\`${name}${door.slice(1)}\``)
  const description = manifest.description.replaceAll('|', '\\|')
  return `| \`${name}\`${link} | ${description} | ${doors.join(', ') || 'none'} |`
}

/** The page of every workspace, and one line for each that says nothing about itself. A site that
 * does not publish the page, or has no workspace, has none. */
export function packagesPage(root: string): {
  page: string | undefined
  count: number
  problems: string[]
} {
  const published =
    existsSync(join(root, PUBLISHED)) &&
    publishedGlobs(root).some((pattern) => matchesGlob(PACKAGES_PAGE, pattern))
  const found = published ? workspaces(root).sort((a, b) => a.folder.localeCompare(b.folder)) : []
  if (found.length === 0) return { page: undefined, count: 0, problems: [] }
  const rows: string[] = []
  const problems: string[] = []
  for (const { name, folder } of found) {
    const path = `${folder}/package.json`
    const manifest = Manifest.safeParse(JSON.parse(readFileSync(join(root, path), 'utf8')))
    if (manifest.success) rows.push(packageRow(root, name, folder, manifest.data))
    else problems.push(`packages-description: ${path}: has no one-line description`)
  }
  const page = [
    '# Packages',
    '',
    "Generated by `pnpm run knowledge` from each workspace's `package.json`; do not edit.",
    '',
    '| Package | What it is | Exports |',
    '| --- | --- | --- |',
    ...rows,
    '',
  ].join('\n')
  return { page, count: rows.length, problems }
}

/** The documents the site publishes; a tree with no published.json publishes none. */
export function publishedDocuments(root: string): string[] {
  if (!existsSync(join(root, PUBLISHED))) return []
  return publishedGlobs(root).flatMap((pattern) => found(root, pattern))
}

function documentSections(root: string): [string, string[]][] {
  const published = publishedDocuments(root)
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
  const packages = packagesPage(root)
  problems.push(...packages.problems)
  if (problems.length > 0) {
    console.error(problems.join('\n'))
    process.exit(1)
  }
  if (packages.page !== undefined) {
    mkdirSync(join(root, dirname(PACKAGES_PAGE)), { recursive: true })
    writeFileSync(join(root, PACKAGES_PAGE), packages.page)
    console.log(`packages-page: ${packages.count} packages in ${PACKAGES_PAGE}`)
  }
  const index = join(root, KNOWLEDGE_INDEX)
  mkdirSync(dirname(index), { recursive: true })
  writeFileSync(index, knowledgeIndex(root, pages))
  console.log(`knowledge-index: ${pages.length} pages in ${KNOWLEDGE_INDEX}`)
}
