import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parse } from 'yaml'

type Step = { id?: string; run?: string }
const workflow: { jobs: Record<string, { steps: Step[] }> } = parse(
  readFileSync(resolve(import.meta.dirname, '../.github/workflows/ci.yml'), 'utf8'),
)

/** The step with the id `scope` of one job of ci.yml, as the workflow writes it. */
function script(job: string): string {
  return workflow.jobs[job]?.steps.find((step) => step.id === 'scope')?.run ?? ''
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

export function scope(
  dir: string,
  event: string,
  before: string,
  sha: string,
  job = 'scope',
): string {
  const output = `${dir}.output`
  writeFileSync(output, '')
  execFileSync('bash', ['--noprofile', '--norc', '-e', '-c', script(job)], {
    cwd: dir,
    encoding: 'utf8',
    stdio: 'pipe',
    env: {
      PATH: process.env.PATH ?? '',
      EVENT: event,
      BASE_REF: 'main',
      BEFORE: before,
      SHA: sha,
      GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: '/dev/null',
    },
  })
  return readFileSync(output, 'utf8').trim()
}

const processo: { jobs: Record<string, { steps: Step[] }> } = parse(
  readFileSync(resolve(import.meta.dirname, '../.github/workflows/processo.yml'), 'utf8'),
)

/**
 * Runs the `queue` step of processo.yml as the runner does, with `gh` answering `body` (or failing
 * when it is null) and `npm` printing the PR_BODY it receives. Returns the exit code and the output.
 */
export function queueApproval(
  refName: string,
  body: string | null,
): { code: number; stdout: string } {
  const bin = mkdtempSync(join(tmpdir(), 'queue-'))
  const stub = (name: string, script: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  stub('gh', body === null ? 'exit 1' : `printf '%s' '${body}'`)
  stub('npm', 'echo "npm $* body=$PR_BODY"')
  const script = processo.jobs.processo?.steps.find((step) => step.id === 'queue')?.run ?? ''
  try {
    const stdout = execFileSync('bash', ['--noprofile', '--norc', '-e', '-c', script], {
      encoding: 'utf8',
      stdio: 'pipe',
      env: {
        PATH: `${bin}:${process.env.PATH ?? ''}`,
        REF_NAME: refName,
        BASE: 'basesha',
        GITHUB_REPOSITORY: 'o/r',
        GH_TOKEN: 'x',
      },
    })
    return { code: 0, stdout }
  } catch (error) {
    const failed = error as { status: number; stdout: string }
    return { code: failed.status, stdout: failed.stdout }
  }
}
