// Defect: a document names, between backticks, a repository path no file has, so the next reader or
// agent goes looking for code that left (the audit of 2026-11-14 found `conversation/turn-log.ts`
// in the boundaries, gone since 2026-10-25). A path is a backticked word with a slash and a file
// extension; it resolves when some file of the repository ends with it, at a folder boundary, so
// `ingestion/index.ts` and `modules/lakehouse/ingestion/index.ts` both name the same file. A folder is a path written
// with a closing slash, or one that starts at a top folder of the repository; in a package's own
// document it resolves inside that package or from the root, so another package's folder of the
// same name does not answer for it. A span with braces is each of its alternatives. A `@conexus/`
// name is a package of the workspace, and a rule a document names beside dependency-cruiser is one
// .dependency-cruiser.cjs holds. Refusals are proved by planting each one in
// check-docs-paths.test.ts.
// Revalidate by 2027-05-14, or when a reference checkout the documents cite is added or renamed.
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, normalize, resolve } from 'node:path'
import { z } from 'zod'
import { withoutFences } from './check-docs-method.ts'

/** Dated records and planned code: what they name was true then, or is yet to be written. */
const RECORDS: readonly [RegExp, string][] = [
  [/^\.agents\/references\/metodo\.md$/, 'the founder-word log names what stood on each date'],
  [/^docs\/decisions\//, 'a decision is a dated record of its reason'],
]

/** A path that is not the repository's. Each line says whose it is. */
const NOT_OURS: readonly [RegExp, string][] = [
  [/^@[^/]+\//, 'a scoped npm package'],
  [/^node_modules\//, 'an installed package'],
  [/(^|\/)dist(\/|$)/, 'a package build'],
  [/^docs\/product\/?$/, 'a folder delivery L23 names before it exists'],
  [/^docs\/adr\/?$/, "the vendored Pocock skills' default folder, which conexus-spec overrides"],
  [/^tests\/helpers\/?$/, 'a reference checkout (Infinitary)'],
  [/^secrets\/$/, "a folder of the server's /etc"],
  [/^marcos\/$/, 'a folder of the conexus-notes repository'],
  [/\.(m?js|d\.ts)$/, 'a library build: the repository writes TypeScript'],
  [/^(mastracode|worker|space|client|connector-builder-ui|config-based)\//, 'a reference checkout'],
  [/^apps\/hub\//, 'the old repository, frozen at e0353c36'],
  [/^src\/lib\//, 'a reference checkout (Open WebUI)'],
  [
    /^packages\/(core|playground|playground-ui|email)(\/|$)/,
    'a reference checkout (Mastra, Documenso)',
  ],
  [
    /^(agent-controller|agent\/goal|tools\/builtin|evals\/run|datasets\/experiment|environment\/build|auth\/storage)/,
    "a folder of Mastra's core or of Mastra Code",
  ],
  [
    /^(shared|server)\/|^src\/conexus\/|^\.conexus\//,
    "a file of a generated app, which the Hub's repository does not hold",
  ],
]

const EXTENSION = /\.(?:ts|tsx|md|json|cjs|mjs|js|sql|ya?ml|grit|svg|css|html|toml|sh)$/
/** What a prose path never holds: a space, a glob, a placeholder, a URL or a second path. */
const NOT_A_PATH = /[\s<>*{}$…|()=,;'"[\]]|:\/\//
const SPAN = /`([^`\n]+)`/g
const LINE_RANGE = /:\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/
const TOP_FOLDER = /^(?:apps|packages|scripts|docs|infra|knowledge|tests|site|\.agents|\.github)\//
const WEB_ADDRESS = /^[\w-]+\.[\w.-]+\//
const PACKAGE_OF = /^((?:apps|packages)\/[^/]+)\//
/** `{a,b}` in a path: a type in braces, `{ a, b }`, holds spaces and is left alone. */
const BRACES = /\{([^{}\s]*,[^{}\s]*)\}/
const WORKSPACE_NAME = /^@conexus\/[a-z0-9-]+/
const RULE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+){2,}$/
const NAMES_RULES = /dependency-cruiser|depcruise/
const NAMED_AS_RULE = /\brule `([^`\n]+)`|`([^`\n]+)` rule\b/g
const Cruiser = z.object({ forbidden: z.array(z.object({ name: z.string() })) })

/** Every folder-boundary suffix of each file, with at least a folder and a name. */
function suffixesOf(files: readonly string[]): ReadonlySet<string> {
  const suffixes = new Set<string>()
  for (const file of files) {
    const parts = file.split('/')
    for (let at = 0; at < parts.length - 1; at += 1) suffixes.add(parts.slice(at).join('/'))
  }
  return suffixes
}

/** Whether a folder a document names holds some file. */
function folderExists(files: readonly string[], document: string, path: string): boolean {
  const folder = path.startsWith('../') ? normalize(join(dirname(document), path)) : path
  if (files.some((file) => file.startsWith(`${folder}/`))) return true
  const inside = document.match(PACKAGE_OF)?.[1]
  return files.some(
    (file) =>
      (inside === undefined || file.startsWith(`${inside}/`)) && `/${file}`.includes(`/${folder}/`),
  )
}

/** Whether a file a document names is some file of the repository. */
function fileExists(suffixes: ReadonlySet<string>, document: string, path: string): boolean {
  return suffixes.has(path.startsWith('../') ? normalize(join(dirname(document), path)) : path)
}

/** A leading slash is a route or a path of a machine, and `@` a package: neither is a folder here. */
function isFolder(path: string): boolean {
  if (EXTENSION.test(path) || /^[/@~]/.test(path) || WEB_ADDRESS.test(path)) return false
  if (path.endsWith('/')) return true
  return TOP_FOLDER.test(path) && !path.slice(path.lastIndexOf('/')).includes('.')
}

function expanded(span: string): string[] {
  const braces = span.match(BRACES)
  if (braces === null) return [span]
  return (braces[1] ?? '')
    .split(',')
    .flatMap((each) => expanded(span.replace(braces[0], () => each)))
}

function spansOf(text: string): string[] {
  return [...withoutFences(text).matchAll(SPAN)].flatMap(([, span = '']) => expanded(span.trim()))
}

function pathsOf(spans: readonly string[]): string[] {
  const paths: string[] = []
  for (const span of spans) {
    const path = span.replace(LINE_RANGE, '').replace(/#.*$/, '').replace(/^\.\//, '')
    if (!path.includes('/') || NOT_A_PATH.test(path)) continue
    if (EXTENSION.test(path) || isFolder(path)) paths.push(path)
  }
  return paths
}

/**
 * The names a text cites as dependency-cruiser rules: the one written beside the word `rule`, and
 * each name of three words or more in a paragraph or list item that names the tool.
 */
function citedRules(text: string): string[] {
  const prose = withoutFences(text)
  const beside = [...prose.matchAll(NAMED_AS_RULE)].map(([, after, ahead]) => after ?? ahead ?? '')
  const near = prose
    .split(/\n\s*\n|\n(?=\s*(?:[-*|]|\d+\.) )/)
    .filter((block) => NAMES_RULES.test(block))
    .flatMap(spansOf)
  return [...beside, ...near].filter((name) => RULE_NAME.test(name))
}

/** The rule names of the repository's dependency-cruiser configuration, or none without one. */
function cruiserRules(root: string): ReadonlySet<string> | undefined {
  const config = resolve(root, '.dependency-cruiser.cjs')
  if (!existsSync(config)) return undefined
  const loaded: unknown = createRequire(import.meta.url)(config)
  return new Set(Cruiser.parse(loaded).forbidden.map((rule) => rule.name))
}

type Fail = (name: string, file: string, detail: string) => void

type Repository = Readonly<{
  root: string
  files: readonly string[]
  packages: ReadonlySet<string>
}>

function missingPaths(
  files: readonly string[],
  suffixes: ReadonlySet<string>,
  document: string,
  spans: readonly string[],
): string[] {
  return pathsOf(spans).filter((path) => {
    const found = isFolder(path)
      ? folderExists(files, document, path.replace(/\/$/, ''))
      : fileExists(suffixes, document, path)
    return !found && !NOT_OURS.some(([pattern]) => pattern.test(path))
  })
}

/** A tree without a package.json has no workspace to answer for a name. */
function missingPackages(packages: ReadonlySet<string>, spans: readonly string[]): string[] {
  if (packages.size === 0) return []
  const named = spans.flatMap((span) => span.match(WORKSPACE_NAME) ?? [])
  return named.filter((name) => !packages.has(name))
}

/** The backticked paths, packages and rules of each document that nothing in the repository answers. */
export function pathProblems(
  texts: ReadonlyMap<string, string>,
  { root, files, packages }: Repository,
  fail: Fail,
): void {
  const suffixes = suffixesOf(files)
  const rules = cruiserRules(root)
  for (const [file, text] of texts) {
    if (RECORDS.some(([pattern]) => pattern.test(file))) continue
    const spans = spansOf(text)
    const problems = {
      'path-missing': missingPaths(files, suffixes, file, spans),
      'package-missing': missingPackages(packages, spans),
      'boundary-rule-missing':
        rules === undefined ? [] : citedRules(text).filter((name) => !rules.has(name)),
    }
    for (const [name, details] of Object.entries(problems)) {
      for (const detail of new Set(details)) fail(name, file, detail)
    }
  }
}
