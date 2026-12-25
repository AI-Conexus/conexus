import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parse } from 'yaml'

type Step = { id?: string; run?: string; if?: string; env?: Record<string, string> }
type Workflow = {
  on: Record<string, unknown>
  env?: Record<string, string>
  jobs: Record<string, { if?: string; permissions?: Record<string, string>; steps: Step[] }>
}
export const workflow: Workflow = parse(
  readFileSync(resolve(import.meta.dirname, '../.github/workflows/ci.yml'), 'utf8'),
)

/** A step of the `scope` job of ci.yml, as the workflow writes it. */
function script(id: 'scope' | 'site'): string {
  return workflow.jobs.scope?.steps.find((step) => step.id === id)?.run ?? ''
}

export function git(dir: string, ...args: string[]): string {
  return execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    encoding: 'utf8',
  }).trim()
}

export function commit(dir: string, files: Record<string, string>): string {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'x')
  return git(dir, 'rev-parse', 'HEAD')
}

/** Runs a scope step on the checked-out commit of `dir`, as a pull request whose base is `base`. */
export function scope(dir: string, base: string, id: 'scope' | 'site' = 'scope'): string {
  git(dir, 'update-ref', 'refs/remotes/origin/main', base)
  const output = `${dir}.output`
  writeFileSync(output, '')
  execFileSync('bash', ['--noprofile', '--norc', '-e', '-c', script(id)], {
    cwd: dir,
    encoding: 'utf8',
    stdio: 'pipe',
    env: {
      PATH: process.env.PATH ?? '',
      BASE: 'origin/main',
      GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: '/dev/null',
    },
  })
  return readFileSync(output, 'utf8').trim()
}

export const processo: Workflow = parse(
  readFileSync(resolve(import.meta.dirname, '../.github/workflows/processo.yml'), 'utf8'),
)
