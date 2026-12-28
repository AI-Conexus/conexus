// Writes docs/llms.txt (the format of llmstxt.org): the pages of docs/explanation/ by module, the
// documents site/published.json publishes, and the subjects no page covers. Before it, writes the
// page of the workspaces from their package.json files. check-docs.ts reads the same way and refuses
// either one when stale. llms.txt is the only map of the repository's documents.
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, matchesGlob, resolve } from 'node:path'
import { parseDocument } from 'yaml'
import { z } from 'zod'
import { splitFrontmatter } from './check-docs-method.ts'
import { workspaces } from './check-docs-stack.ts'

export const KNOWLEDGE_INDEX = 'docs/llms.txt'
/** The globs of what the site shows, from the repository root; the site reads the same file. */
export const PUBLISHED = 'site/published.json'
export const PACKAGES_PAGE = 'docs/reference/packages.md'
const REPOSITORY_SECTION = 'In the repository, not on the site'
const HEADER = [
  '# Conexus',
  `> Each link is a path from the repository root; on the site it is \`https://dev.conexus.fun<path>\`. The links under "${REPOSITORY_SECTION}" are read in the repository.`,
]
/** The sections of the published documents that are not pages of docs/explanation/, in the index's order. */
const DOCUMENTS: readonly (readonly [string, RegExp])[] = [
  ['Start', /^docs\/(start\.md|glossary\.md|tutorials\/)/],
  ['How-to', /^docs\/how-to\//],
  ['Decisions', /^docs\/decisions\//],
  ['Rules', /^docs\/(architecture\.md$|rules\/)/],
  ['Reference', /^(docs\/reference|packages)\//],
  ['Product', /^(VISION\.md$|docs\/product\/)/],
]
/** The sections left out when they have no line. */
const OPTIONAL = ['Start', 'How-to', REPOSITORY_SECTION]
/** The documents at the root that only the repository shows; they need no front matter. */
const ROOT_DOCUMENTS = ['AGENTS.md', 'README.md', 'DESIGN.md', 'PRODUCT.md']
/** The folder's writing rules, not a page. */
const MAP = 'docs/explanation/AGENTS.md'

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

/** The fields of a document's front matter, none without one; undefined when it is not YAML. */
function fields(text: string): unknown {
  const document = parseDocument(splitFrontmatter(text).header)
  return document.errors.length > 0 ? undefined : (document.toJS() ?? {})
}

function frontmatter(path: string, text: string): Page | string[] {
  const read = fields(text)
  if (read === undefined) return ['yaml']
  const parsed = KnowledgePage.safeParse(read)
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
  for (const path of found(root, 'docs/explanation/**/*.md')) {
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
    const folder = path.split('/')[2] ?? ''
    const lines = folders.get(folder) ?? []
    lines.push(entry(page.title, path, page.description))
    folders.set(folder, lines)
  }
  return [...folders]
    .filter(([, lines]) => lines.length > 0)
    .map(([folder, lines]) => [labels.get(folder) ?? folder, lines])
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
    '---',
    'description: What each workspace of the repository is and what it exports.',
    '---',
    '',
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

const Described = z.object({ description: OneLine })

const PACKAGE_README = /^packages\/[^/]+\/README\.md$/

/** The sentence that follows a document's link: its front matter's `description`, or, for a
 * package's README, which is product code and carries none, its package.json's. */
function description(root: string, path: string): string | undefined {
  if (PACKAGE_README.test(path)) {
    const manifest = join(root, dirname(path), 'package.json')
    if (!existsSync(manifest)) return undefined
    return Described.safeParse(JSON.parse(readFileSync(manifest, 'utf8'))).data?.description
  }
  return Described.safeParse(fields(readFileSync(join(root, path), 'utf8'))).data?.description
}

/** One line for each document of docs/, or published one, that has no one-line `description`. A
 * decision's `Status:` line serves in its place, and a knowledge page's fields are checked above. */
export function descriptionProblems(root: string): string[] {
  const documents = new Set([...found(root, 'docs/**/*.md'), ...publishedDocuments(root)])
  return [...documents]
    .filter((path) => !/^docs\/(decisions|explanation)\//.test(path))
    .filter((path) => description(root, path) === undefined)
    .map((path) => `description-missing: ${path}: has no one-line description`)
}

/** A document's line: its first line is the title, and the sentence is its description, or a
 * decision's `Status:`. */
function documentEntry(root: string, path: string): string {
  const lines = splitFrontmatter(readFileSync(join(root, path), 'utf8')).body.split('\n')
  const written = lines.filter((line) => line.trim() !== '')
  const title = (written[0] ?? path).replace(/^#+/, '').trim()
  if (!path.startsWith('docs/decisions/')) return entry(title, path, description(root, path))
  const status = written[1]?.match(/^Status: (.+)$/)?.[1]
  return entry(title.replace(/^(\d{4})\. /, '$1 '), path, status)
}

function documentSections(root: string): [string, string[]][] {
  const published = publishedDocuments(root)
  return DOCUMENTS.map(([title, pattern]) => [
    title,
    published.filter((path) => pattern.test(path)).map((path) => documentEntry(root, path)),
  ])
}

/** Each server folder with a door, each web subject and each workspace package that no page's `code` reaches into. */
function undocumented(root: string, pages: readonly Page[]): string[] {
  const code = pages.flatMap(({ page }) => page.code)
  // A path in code reaches a subject when it holds the subject's folder or lies inside it.
  function covered(folder: string): boolean {
    return code.some((path) => covers(path, folder) || covers(folder, path))
  }
  const webSubjects = found(root, 'apps/web/src/features/*/**/*.{ts,tsx}').map((file) =>
    file.split('/').slice(0, 5).join('/'),
  )
  const folders = [
    ...found(root, 'apps/server/src/{modules,platform}/**/index.ts').map(dirname),
    ...new Set(webSubjects),
  ]
  const packages = workspaces(root).sort((a, b) => a.name.localeCompare(b.name))
  return [
    ...folders.filter((folder) => !covered(folder)),
    ...packages.filter(({ folder }) => !covered(folder)).map(({ name }) => name),
  ].map((subject) => `- ${subject}`)
}

/** Each document of docs/ the site does not publish, and the documents at the root. */
function repositoryOnly(root: string): string[] {
  const published = new Set(publishedDocuments(root))
  return [
    ...found(root, 'docs/**/*.md'),
    ...ROOT_DOCUMENTS.filter((path) => existsSync(join(root, path))),
  ]
    .filter((path) => !published.has(path) && !path.startsWith('docs/explanation/'))
    .map((path) => documentEntry(root, path))
}

/** The sections in order, those of one title joined under the first. */
function joined(sections: readonly (readonly [string, string[]])[]): [string, string[]][] {
  const byTitle = new Map<string, string[]>()
  for (const [title, lines] of sections)
    byTitle.set(title, [...(byTitle.get(title) ?? []), ...lines])
  return [...byTitle]
}

export function knowledgeIndex(root: string, pages: readonly Page[]): string {
  // The start documents open the Start module's section, before the pages of docs/explanation/start.
  const documents = documentSections(root)
  const sections = joined([
    ...documents.filter(([title]) => title === 'Start'),
    ...moduleSections(root, pages),
    ...documents.filter(([title]) => title !== 'Start'),
    [REPOSITORY_SECTION, repositoryOnly(root)],
    ['Not documented yet', undocumented(root, pages)],
  ]).filter(([title, lines]) => !OPTIONAL.includes(title) || lines.length > 0)
  const blocks = sections.map(([title, lines]) => [`## ${title}`, ...lines].join('\n'))
  return `${[...HEADER, ...blocks].join('\n\n')}\n`
}

if (import.meta.main) {
  const root = resolve(process.argv[2] ?? '.')
  const { pages, problems } = knowledgePages(root)
  const packages = packagesPage(root)
  problems.push(...packages.problems, ...descriptionProblems(root))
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
