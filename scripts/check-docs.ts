// Defect: a document grows past its ceiling, says nothing about itself in the generated map, holds a link that goes
// nowhere or a backticked path no file has (check-docs-paths.ts), repeats or cites a rule that does not exist, names a retired process, or a skill's name leaves its folder's (delivery L24); the method's
// own refusals are in check-docs-method.ts, and the stack map's in check-docs-stack.ts.
// A page of knowledge/ also names packages and code that exist, and knowledge/llms.txt is what
// knowledge-index.ts writes. With --base, it names the pages that cover a changed file, warns on each of
// them the diff leaves as it was, and refuses nothing for either.
// A link is inline or a reference definition, and a fragment must name a heading of the Markdown
// file it points to, an ATX or a Setext heading, read by its rendered text. Refusals are proved by
// planting each one in check-docs.test.ts, and the links' cases in check-docs-links.test.ts.
// Revalidate by 2027-04-13, or when the list in delivery L24 changes.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { parse } from 'yaml'
import { decisionProblems, isDecision, withoutStatusLine } from './check-docs-decisions.ts'
import {
  methodProblems,
  RULE_DEFINITION,
  splitFrontmatter,
  withoutFences,
  words,
} from './check-docs-method.ts'
import { pathProblems } from './check-docs-paths.ts'
import { publishedProblems } from './check-docs-published.ts'
import { stackProblems, workspaceNames } from './check-docs-stack.ts'
import { runCommand } from './command.ts'
import {
  covers,
  descriptionProblems,
  KNOWLEDGE_INDEX,
  knowledgeIndex,
  knowledgePages,
  modules,
  PACKAGES_PAGE,
  PUBLISHED,
  packagesPage,
} from './knowledge-index.ts'
import { repositoryFiles } from './repository-files.ts'

const args = parseArgs({ options: { base: { type: 'string' } }, allowPositionals: true })
const root = resolve(args.positionals[0] ?? '.')

const CEILINGS: readonly (readonly [RegExp, number])[] = [
  [/^AGENTS\.md$/, 400],
  [/^VISION\.md$/, 1625],
  [/^docs\/roadmap\.md$/, 1600],
  [/^docs\/architecture\.md$/, 2500],
  [/^docs\/guides\/code\.md$/, 3500],
  [/^docs\/guides\/security\.md$/, 3000],
  [/^docs\/guides\/(data|design)\.md$/, 2500],
  [/^docs\/guides\/(testing|web)\.md$/, 2000],
  [/^docs\/guides\/docs\.md$/, 1500],
  [/^docs\/guides\/delivery\.md$/, 590],
  [/^\.agents\/references\/delivery\.md$/, 1710],
  [/^\.agents\/references\/metodo\.md$/, 600],
  [/^docs\/decisions\/.+\.md$/, 350],
  [/^docs\/how-to\/[^/]+\.md$/, 800],
  [/^knowledge\/.+\.md$/, 1500],
  [/^\.agents\/skills\/(?!gril|domain|codeb|wayf|proto)[^/]+\/SKILL\.md$/, 1000],
  [/^\.agents\/skills\/[^/]+\/references\/[^/]+\.md$/, 1500],
]
const RETIRED = [
  /\bwave\b/i,
  /\bN[0-5]\b/,
  /\breceipts?\b/i,
  /\bFactory (?:review|robot)/i,
  /\bCodex review\b/i,
  /\bconexus-prove\b/,
  /\bconexus-development\b/,
  /\bdossier\b/i,
  /\bDatabaseReach/,
]
const RETIRED_HOME = 'docs/guides/delivery.md'
const RULE_ID = /\b([CDLSTVWX]\d{1,3})\b/g

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name === '.git') return []
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

const files = [
  ...['AGENTS.md', 'README.md', 'CLAUDE.md', 'VISION.md'].map((name) => join(root, name)),
  ...walk(join(root, 'docs')),
  ...walk(join(root, '.agents/skills')),
  ...walk(join(root, '.agents/references')),
  ...walk(join(root, 'knowledge')),
]
  .filter((path) => path.endsWith('.md') && existsSync(path))
  .map((path) => relative(root, path))
  .sort()

const problems: string[] = []
function fail(name: string, file: string, detail: string) {
  problems.push(`${name}: ${file}: ${detail}`)
}

function withoutCode(text: string): string {
  return withoutFences(text).replace(/`[^`\n]*`/g, '')
}

/** Whose front matter is metadata no ceiling counts. A knowledge page's is counted. */
const FRONT_MATTER_UNCOUNTED = /^(docs\/|VISION\.md$)|\/SKILL\.md$/

function body(file: string, text: string): string {
  if (isDecision(file)) return withoutStatusLine(text)
  if (!FRONT_MATTER_UNCOUNTED.test(file)) return text
  return splitFrontmatter(text).body
}

function checkCeiling(file: string, text: string) {
  const ceiling = CEILINGS.find(([pattern]) => pattern.test(file))?.[1]
  if (ceiling !== undefined) {
    const count = words(body(file, text))
    if (count > ceiling)
      fail('document-too-long', file, `${count} words, the ceiling is ${ceiling}`)
  }
}

function checkSkillHeader(file: string, text: string) {
  if (!file.endsWith('/SKILL.md')) return
  const fields: unknown = parse(splitFrontmatter(text).header)
  const name =
    typeof fields === 'object' && fields !== null && 'name' in fields ? fields.name : undefined
  const folder = basename(dirname(file))
  if (name !== folder)
    fail('skill-name-differs-from-folder', file, `${String(name)} is not ${folder}`)
}

const INLINE_LINK = /\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g
const REFERENCE_DEFINITION = /^ {0,3}\[[^\]^][^\]]*\]:[ \t]*<?([^\s>]+)>?/gm

const ATX_HEADING = /^ {0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/
const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/
const NOT_A_PARAGRAPH = /^(?: {4}|\s*(?:#|>|[-+*][ \t]|\d+[.)][ \t]|(?:=+|-+)[ \t]*$))/

/** The text of each heading, ATX or Setext, as written. A Setext underline needs a paragraph line directly above it. */
function headingTitles(text: string): string[] {
  const lines = withoutFences(splitFrontmatter(text).body).split('\n')
  const titles: string[] = []
  lines.forEach((line, i) => {
    const atx = line.match(ATX_HEADING)?.[1]
    if (atx !== undefined) titles.push(atx)
    const above = lines[i - 1]
    if (SETEXT_UNDERLINE.test(line) && above?.trim() && !NOT_A_PARAGRAPH.test(above)) {
      titles.push(above.trim())
    }
  })
  return titles
}

/** Emphasis, code and link markup gone; an underscore inside a word, as in `snake_case`, is text. */
function renderedText(title: string): string {
  return title
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .split(/(`[^`]*`)/)
    .map((part, i) =>
      i % 2 === 1
        ? part.replace(/`/g, '')
        : part
            .replace(/[*~]/g, '')
            .replace(/(?<![\p{L}\p{N}])_+(?=[^\s_])/gu, '')
            .replace(/(?<=[^\s_])_+(?![\p{L}\p{N}])/gu, ''),
    )
    .join('')
}

/** The ids GitHub gives a document's headings: lower case, punctuation gone, repeats numbered. */
function headingIds(text: string): Set<string> {
  const ids = new Set<string>()
  const seen = new Map<string, number>()
  for (const title of headingTitles(text)) {
    const slug = renderedText(title)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M} _-]/gu, '')
      .replace(/ /g, '-')
    const repeats = seen.get(slug) ?? 0
    seen.set(slug, repeats + 1)
    ids.add(repeats === 0 ? slug : `${slug}-${repeats}`)
  }
  return ids
}

/** A fragment with a malformed escape, such as `50%`, names no heading: GitHub drops `%` from ids. */
function decoded(fragment: string): string {
  try {
    return decodeURIComponent(fragment)
  } catch {
    return fragment
  }
}

/** The file a link points to. A link that starts with / is read from the repository root, as GitHub
 * and Docusaurus read it; any other from the folder of the file it is in. */
function linkTarget(file: string, path: string): string {
  if (path === '') return resolve(root, file)
  return path.startsWith('/') ? join(root, path) : resolve(root, dirname(file), path)
}

function checkLinks(file: string, text: string) {
  const code = withoutCode(text)
  const targets = [...code.matchAll(INLINE_LINK), ...code.matchAll(REFERENCE_DEFINITION)]
  for (const match of targets) {
    const [path = '', fragment] = (match[1] ?? '').split('#')
    if (/^[a-z][a-z0-9+.-]*:/i.test(path)) continue
    const target = linkTarget(file, path)
    if (!existsSync(target)) fail('broken-link', file, path)
    else if (fragment && target.endsWith('.md') && statSync(target).isFile()) {
      const id = decoded(fragment).toLowerCase()
      if (!headingIds(readFileSync(target, 'utf8')).has(id)) {
        fail('broken-fragment', file, `${path}#${fragment}`)
      }
    }
  }
}

function checkRules(texts: ReadonlyMap<string, string>) {
  const defined = new Map<string, string>()
  for (const [file, text] of texts) {
    if (!/^(docs\/guides|\.agents\/references)\//.test(file)) continue
    for (const line of text.split('\n')) {
      const id = line.match(RULE_DEFINITION)?.[1]
      if (id === undefined) continue
      const first = defined.get(id)
      if (first !== undefined) fail('rule-defined-twice', file, `${id} is also in ${first}`)
      else defined.set(id, file)
    }
  }
  for (const [file, text] of texts) {
    for (const match of withoutCode(text).matchAll(RULE_ID)) {
      const id = match[1] ?? ''
      if (!defined.has(id)) fail('rule-missing', file, `${id} is cited and defined nowhere`)
    }
  }
}

function checkRetired(file: string, text: string) {
  if (file === RETIRED_HOME) return
  for (const pattern of RETIRED) {
    const hit = text.match(pattern)?.[0]
    if (hit !== undefined) fail('retired-name', file, hit)
  }
}

const repository = repositoryFiles(root, () => walk(root)).map((path) => relative(root, path))
const knowledge = knowledgePages(root)

const undescribed = descriptionProblems(root)

function checkKnowledge() {
  problems.push(...knowledge.problems, ...undescribed)
  const names = workspaceNames(root)
  for (const { path, page } of knowledge.pages) {
    for (const name of page.packages) {
      if (!names.has(name)) fail('knowledge-package', path, name)
    }
    for (const code of page.code) {
      if (!repository.some((file) => covers(code, file))) fail('knowledge-code', path, code)
    }
  }
  checkKnowledgeIndex()
}

function checkPackagesPage() {
  const { page, problems: unnamed } = packagesPage(root)
  problems.push(...unnamed)
  if (page === undefined || unnamed.length > 0) return
  const path = join(root, PACKAGES_PAGE)
  if (!existsSync(path) || readFileSync(path, 'utf8') !== page) {
    fail('packages-page-stale', PACKAGES_PAGE, 'run pnpm run knowledge')
  }
}

function checkKnowledgeIndex() {
  if (knowledge.problems.length > 0 || undescribed.length > 0) return
  const path = join(root, KNOWLEDGE_INDEX)
  const written = existsSync(path) ? readFileSync(path, 'utf8') : undefined
  // A repository with no page and nothing published needs no index file.
  const published = existsSync(join(root, PUBLISHED))
  if (written === undefined && knowledge.pages.length === 0 && !published) return
  if (written !== knowledgeIndex(root, knowledge.pages)) {
    fail('knowledge-index-stale', KNOWLEDGE_INDEX, 'run pnpm run knowledge')
  }
}

function reportCoveringPages(base: string) {
  // --no-renames keeps the path a moved file left, which is the one a page still names.
  const diff = ['diff', '--name-only', '--no-renames', '-z', `${base}...HEAD`]
  let output: string
  try {
    output = runCommand('git', diff, { cwd: root })
  } catch {
    console.log(`pages covering changed files: not listed, git cannot diff ${base}...HEAD`)
    return
  }
  const changed = output.split('\0').filter(Boolean)
  for (const { path, page } of knowledge.pages) {
    for (const code of page.code) {
      if (changed.some((file) => covers(code, file))) {
        console.log(`pages covering changed files: ${path} (${code})`)
      }
    }
    const covered = changed.filter((file) => page.code.some((code) => covers(code, file)))
    if (covered.length > 0 && !changed.includes(path)) warnUnchangedPage(path, covered)
  }
}

/** A GitHub Actions command ends at a line break and reads `%` as an escape; a file name holds both. */
function commandText(text: string): string {
  return text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
}

function warnUnchangedPage(path: string, covered: string[]) {
  const message = `O diff muda arquivos do code desta página, e ela não muda: ${covered.join(', ')}. Atualize a página neste pull request ou no próximo (delivery L21).`
  console.log(`::warning file=${commandText(path)}::${commandText(message)}`)
}

const texts = new Map(files.map((file) => [file, readFileSync(join(root, file), 'utf8')]))
for (const [file, text] of texts) {
  checkCeiling(file, text)
  checkSkillHeader(file, text)
  checkLinks(file, text)
  checkRetired(file, text)
}
checkRules(texts)
const decisionFolders = modules(root).flatMap((each) => (each.decisions ? [each.folder] : []))
problems.push(...methodProblems(texts), ...decisionProblems(texts, new Set(decisionFolders)))
// The package instructions are read for their paths alone: no ceiling or rule check is theirs.
const instructions = repository.filter((path) => /^(apps|packages)\/[^/]+\/AGENTS\.md$/.test(path))
pathProblems(
  new Map([
    ...texts,
    ...instructions.map((file) => [file, readFileSync(join(root, file), 'utf8')] as const),
  ]),
  { root, files: repository, packages: workspaceNames(root) },
  fail,
)
problems.push(...stackProblems(root), ...publishedProblems(root))
checkKnowledge()
checkPackagesPage()
if (args.values.base !== undefined) reportCoveringPages(args.values.base)

if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`check-docs: ${files.length} documents ok`)
