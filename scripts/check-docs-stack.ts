// Defect: a package a workspace depends on, or a Python dependency of apps/extraction, has no row in
// the stack map; a row repeats or names nothing the repository uses; or the Python project file is
// one the check cannot read.
// Refusals are proved by planting each one in check-docs-stack.test.ts.
// Revalidate by 2027-04-13, or when the repository's dependencies move out of package.json and pyproject.toml.
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join, relative } from 'node:path'
import { z } from 'zod'
import { withoutFences } from './check-docs-method.ts'
import { PYTHON_PROJECT, pythonDependencies } from './check-docs-python.ts'
import { runCommand } from './command.ts'

const STACK = 'docs/reference/stack.md'
/** What the repository runs that no package.json declares: the database, the runtime, the images and the two package managers. */
const OTHER_PIECES = ['PostgreSQL', 'Node', 'Docker', 'cloudflared', 'uv', 'pnpm']

const SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
const Manifest = z.looseObject({
  name: z.string().optional(),
  ...Object.fromEntries(
    SECTIONS.map((section) => [section, z.record(z.string(), z.string()).optional()]),
  ),
})
type Manifest = z.infer<typeof Manifest>
type Fail = (name: string, file: string, detail: string) => void

function manifest(dir: string): Manifest {
  return Manifest.parse(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')))
}

const Projects = z.array(z.object({ name: z.string().optional(), path: z.string() }))

/** Each workspace's name and folder, from the root, as pnpm reads pnpm-workspace.yaml. */
export function workspaces(root: string): { name: string; folder: string }[] {
  if (!existsSync(join(root, 'pnpm-workspace.yaml'))) return []
  const top = realpathSync(root)
  const listed = runCommand('pnpm', ['ls', '-r', '--depth', '-1', '--json'], { cwd: root })
  return Projects.parse(JSON.parse(listed)).flatMap(({ name, path }) => {
    const folder = relative(top, path)
    return folder === '' || name === undefined ? [] : [{ name, folder }]
  })
}

/** The root and each workspace. */
function manifests(root: string): Manifest[] {
  return [manifest(root), ...workspaces(root).map(({ folder }) => manifest(join(root, folder)))]
}

const TABLE_RULE = /^\|(?:\s*:?-+:?\s*\|)+\s*$/
/** The first cell of each table row of the map, code marks gone; a header is the line above a rule. */
function stackRows(text: string): string[] {
  const lines = withoutFences(text).split('\n')
  return lines
    .filter((line, i) => {
      const next = lines[i + 1] ?? ''
      return line.startsWith('|') && !TABLE_RULE.test(line) && !TABLE_RULE.test(next)
    })
    .map((line) => (line.split('|')[1] ?? '').replace(/`/g, '').trim())
}

/** The npm packages the workspaces declare, but for the repository's own. */
function npmPieces(all: Manifest[]): string[] {
  const own = new Set(all.map((each) => each.name))
  return all
    .flatMap((each) => SECTIONS.map((section) => each[section]))
    .flatMap((declared) => Object.keys(declared ?? {}))
    .filter((name) => !own.has(name))
}

/** Every piece the repository declares: the npm packages, the Python project's and what no manifest holds. */
function declaredPieces(root: string, fail: Fail): Set<string> {
  const python = pythonDependencies(root)
  for (const where of python.unread) fail('stack-python-unread', PYTHON_PROJECT, where)
  return new Set([...OTHER_PIECES, ...npmPieces(manifests(root)), ...python.names])
}

function rowProblems(listed: string[], pieces: Set<string>, fail: Fail) {
  const rows = new Set(listed)
  for (const [i, row] of listed.entries()) {
    if (listed.indexOf(row) !== i) fail('stack-row-twice', STACK, row)
  }
  for (const piece of pieces) {
    if (!rows.has(piece)) fail('stack-row-missing', STACK, piece)
  }
  for (const row of listed) {
    if (!pieces.has(row)) fail('stack-row-unknown', STACK, row)
  }
}

/** The name of the root package and of each workspace's. */
export function workspaceNames(root: string): Set<string> {
  if (!existsSync(join(root, 'package.json'))) return new Set()
  const names = workspaces(root).map(({ name }) => name)
  return new Set([manifest(root).name ?? [], names].flat())
}

/** The refusals of the stack map over a tree: one line each, `name: file: detail`. */
export function stackProblems(root: string): string[] {
  const problems: string[] = []
  const fail: Fail = (name, file, detail) => problems.push(`${name}: ${file}: ${detail}`)
  if (!existsSync(join(root, 'package.json'))) return problems
  const path = join(root, STACK)
  const listed = existsSync(path) ? stackRows(readFileSync(path, 'utf8')) : []
  rowProblems(listed, declaredPieces(root, fail), fail)
  return problems
}
