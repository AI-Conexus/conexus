import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const SCRIPT = resolve(import.meta.dirname, 'check-docs.ts')
const dirs: string[] = []
export function removeChecked() {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
}

/** The repository's own module list, which the check reads. */
export const MODULES_FILE = readFileSync(
  resolve(import.meta.dirname, '../site/modules.json'),
  'utf8',
)

/** A document of docs/ with the one-line description the check asks of it. */
export function described(body: string): string {
  return `---\ndescription: A planted page.\n---\n${body}`
}

export const CLEAN: Record<string, string> = {
  'AGENTS.md': '# Instructions\n',
  'docs/guides/code.md': described('# Code\n\n- **C1.** A rule.\n'),
  'site/modules.json': MODULES_FILE,
}

/** Writes a temporary tree: the clean one, changed by the files given. */
export function plant(changes: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-docs-'))
  dirs.push(dir)
  for (const [path, content] of Object.entries({ ...CLEAN, ...changes })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  return dir
}

export function checkTree(dir: string, ...args: string[]) {
  return spawnSync('node', [SCRIPT, dir, ...args], { encoding: 'utf8', timeout: 120_000 })
}

/** Runs check-docs.ts over a planted tree. */
export function check(changes: Record<string, string>) {
  return checkTree(plant(changes))
}

export const STACK_TREE: Record<string, string> = {
  'package.json': JSON.stringify({ devDependencies: { yaml: '1' } }),
  'pnpm-workspace.yaml': 'packages:\n  - apps/*\n',
  'apps/a/package.json': JSON.stringify({
    name: '@x/a',
    dependencies: { fastify: '1', '@x/b': '1' },
  }),
  'apps/b/package.json': JSON.stringify({ name: '@x/b', devDependencies: { yaml: '1' } }),
}

export function stack(...pieces: string[]): string {
  const rows = pieces.map((piece) => `| \`${piece}\` | x |`)
  return described(['# Stack', '', '| Piece | Used in |', '| --- | --- |', ...rows, ''].join('\n'))
}

export const OTHER = ['PostgreSQL', 'Node', 'Docker', 'cloudflared', 'uv', 'pnpm']
