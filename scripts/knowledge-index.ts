// Reads the pages of knowledge/ and writes knowledge/llms.txt from their frontmatter and the
// packages' READMEs; check-docs.ts reads them the same way and refuses a stale index.
import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { parse } from 'yaml'
import { z } from 'zod'
import { splitFrontmatter } from './check-docs-method.ts'

export const KNOWLEDGE_INDEX = 'knowledge/llms.txt'
export const EMPTY_INDEX = '# Conexus knowledge\n'
/** The map of the folder, whose frontmatter only hides the site's empty contents list. */
const MAP = 'knowledge/README.md'

const OneLine = z.string().trim().min(1).regex(/^.*$/)

const KnowledgePage = z.object({
  title: OneLine,
  description: OneLine,
  packages: z.array(z.string().regex(/^@conexus\//)).min(1),
  code: z.array(z.string().min(1)).min(1),
})

type Page = { path: string; page: z.infer<typeof KnowledgePage> }
type Readme = { path: string; firstLine: string }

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

/** A Markdown link from the index, relative to the folder it lives in. */
function link(text: string, path: string): string {
  const escaped = text.replace(/[[\]\\]/g, '\\$&')
  return `[${escaped}](${relative(dirname(KNOWLEDGE_INDEX), path)})`
}

function renderIndex(pages: readonly Page[], readmes: readonly Readme[]): string {
  const entries = [
    ...pages.map(({ path, page }) => `- ${link(page.title, path)}: ${page.description}`),
    ...readmes.map(({ path, firstLine }) => `- ${link(firstLine, path)}`),
  ]
  return entries.length > 0 ? `${EMPTY_INDEX}\n${entries.join('\n')}\n` : EMPTY_INDEX
}

export function knowledgeIndex(root: string, pages: readonly Page[]): string {
  const readmes = found(root, 'packages/*/README.md').map((path) => {
    const lines = readFileSync(join(root, path), 'utf8').split('\n')
    const first = lines.find((line) => line.trim() !== '') ?? path
    return { path, firstLine: first.replace(/^#+/, '').trim() }
  })
  return renderIndex(pages, readmes)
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
