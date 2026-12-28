// Defect: a document names, between backticks, a repository path no file has, so the next reader or
// agent goes looking for code that left (the audit of 2026-11-14 found `conversation/turn-log.ts`
// in the boundaries, gone since 2026-10-25). A path is a backticked word with a slash and a file
// extension; it resolves when some file of the repository ends with it, at a folder boundary, so
// `ingestion/index.ts` and `modules/lakehouse/ingestion/index.ts` both name the same file. A folder is a path written
// with a closing slash, or one that starts at a top folder of the repository; in a package's own
// document it resolves inside that package or from the root, so another package's folder of the
// same name does not answer for it. Refusals are proved by planting each one in
// check-docs-paths.test.ts.
// Revalidate by 2027-05-14, or when a reference checkout the documents cite is added or renamed.
import { dirname, join, normalize } from 'node:path'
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

function pathsOf(text: string): string[] {
  const paths: string[] = []
  for (const [, span = ''] of withoutFences(text).matchAll(SPAN)) {
    const path = span.trim().replace(LINE_RANGE, '').replace(/#.*$/, '').replace(/^\.\//, '')
    if (!path.includes('/') || NOT_A_PATH.test(path)) continue
    if (EXTENSION.test(path) || isFolder(path)) paths.push(path)
  }
  return paths
}

/** The backticked file and folder paths of each document that nothing in the repository answers. */
export function pathProblems(
  texts: ReadonlyMap<string, string>,
  files: readonly string[],
  fail: (name: string, file: string, detail: string) => void,
): void {
  const suffixes = suffixesOf(files)
  for (const [file, text] of texts) {
    if (RECORDS.some(([pattern]) => pattern.test(file))) continue
    for (const path of new Set(pathsOf(text))) {
      const found = isFolder(path)
        ? folderExists(files, file, path.replace(/\/$/, ''))
        : fileExists(suffixes, file, path)
      if (!found && !NOT_OURS.some(([pattern]) => pattern.test(path)))
        fail('path-missing', file, path)
    }
  }
}
