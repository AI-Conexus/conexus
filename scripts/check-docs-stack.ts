// Defect: a package a workspace depends on, or a Python dependency of apps/extraction, has no row in
// the stack map; a row repeats or names nothing the repository uses; or a workspace pattern or the
// Python project file is one the check cannot read.
// Refusals are proved by planting each one in check-docs-stack.test.ts.
// Revalidate by 2027-04-13, or when the repository's dependencies move out of package.json and pyproject.toml.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { z } from 'zod'
import { withoutFences } from './check-docs-method.ts'
import { PYTHON_PROJECT, pythonDependencies } from './check-docs-python.ts'

const STACK = 'docs/reference/stack.md'
/** What the repository runs that no package.json declares: the database, the runtime, the images and the Python project's package manager. */
const OTHER_PIECES = ['PostgreSQL', 'Node', 'Docker', 'cloudflared', 'uv']

const SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
const Manifest = z.looseObject({
  name: z.string().optional(),
  workspaces: z.array(z.string()).optional(),
  ...Object.fromEntries(
    SECTIONS.map((section) => [section, z.record(z.string(), z.string()).optional()]),
  ),
})
type Manifest = z.infer<typeof Manifest>
type Fail = (name: string, file: string, detail: string) => void

function manifest(dir: string): Manifest {
  return Manifest.parse(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')))
}

/** The folders a workspace pattern names: a folder, or `folder/*` read as every folder under it with a package.json. */
function workspaceDirs(root: string, pattern: string, fail: Fail): string[] {
  const parent = pattern.endsWith('/*') ? pattern.slice(0, -2) : undefined
  if (/[*!?[{]/.test(parent ?? pattern)) {
    fail('stack-workspace-unread', 'package.json', pattern)
    return []
  }
  if (parent === undefined) return [join(root, pattern)]
  const folder = join(root, parent)
  if (!existsSync(folder)) return []
  return readdirSync(folder)
    .map((name) => join(folder, name))
    .filter((dir) => existsSync(join(dir, 'package.json')))
}

/** Each workspace's name and folder, from the root. */
export function workspaces(root: string): { name: string; folder: string }[] {
  if (!existsSync(join(root, 'package.json'))) return []
  return (manifest(root).workspaces ?? [])
    .flatMap((pattern) => workspaceDirs(root, pattern, () => undefined))
    .flatMap((dir) => {
      const name = manifest(dir).name
      return name === undefined ? [] : [{ name, folder: relative(root, dir) }]
    })
}

/** The root and each workspace. */
function manifests(root: string, fail: Fail): Manifest[] {
  const top = manifest(root)
  const dirs = (top.workspaces ?? []).flatMap((pattern) => workspaceDirs(root, pattern, fail))
  return [top, ...dirs.map(manifest)]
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
  return new Set([...OTHER_PIECES, ...npmPieces(manifests(root, fail)), ...python.names])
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
