// A stand-in for `gh` on PATH that answers the calls of scripts/github.ts from a fixture and records
// every call, so the delivery gates are proved by running them.
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after } from 'node:test'
import { z } from 'zod'

export type Fixture = {
  comments?: [login: string, body: string][]
  writers?: string[]
  head?: string
  issue?: { state: string; state_reason: string | null; body: string }
}

const FAKE = `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require('node:fs')
const args = process.argv.slice(2)
appendFileSync(process.env.LAB_LOG, JSON.stringify(args) + '\\n')
const fixture = JSON.parse(readFileSync(process.env.LAB_FIXTURE, 'utf8'))
const path = args.find((arg) => arg.startsWith('repos/')) ?? ''
if (path.endsWith('/comments')) {
  for (const [login, body] of fixture.comments ?? []) console.log(JSON.stringify({ login, body }))
} else if (path.endsWith('/permission')) {
  const login = path.split('/').at(-2)
  console.log((fixture.writers ?? []).includes(login) ? 'write' : 'read')
} else if (path.includes('/pulls/')) console.log(fixture.head)
else if (path.includes('/issues/')) console.log(JSON.stringify(fixture.issue))
`

const dirs: string[] = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

export function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-gates-'))
  dirs.push(dir)
  return dir
}

/** A repository whose branch `topic` changes `files` since `main`. */
export function branch(files: string[]): string {
  const dir = folder()
  function git(...args: string[]): void {
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      cwd: dir,
      timeout: 120_000,
    })
  }
  git('init', '-q', '-b', 'main')
  git('commit', '-q', '-m', 'base', '--allow-empty')
  git('checkout', '-q', '-b', 'topic')
  for (const file of files) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), 'changed\n')
  }
  git('add', '.')
  git('commit', '-q', '-m', 'change', '--allow-empty')
  return dir
}

export function runScript(
  script: string,
  args: string[],
  fixture: Fixture,
  env: Record<string, string> = {},
) {
  const dir = folder()
  const log = join(dir, 'gh.log')
  writeFileSync(join(dir, 'gh'), FAKE)
  chmodSync(join(dir, 'gh'), 0o755)
  writeFileSync(join(dir, 'fixture.json'), JSON.stringify(fixture))
  writeFileSync(log, '')
  const run = spawnSync('node', [script, ...args], {
    encoding: 'utf8',
    timeout: 120_000,
    env: {
      ...process.env,
      HEAD_SHA: '',
      QUEUE_REF: '',
      PR: '',
      ...env,
      PATH: `${dir}:${process.env.PATH}`,
      GITHUB_REPOSITORY: 'acme/repo',
      LAB_LOG: log,
      LAB_FIXTURE: join(dir, 'fixture.json'),
    },
  })
  const calls = readFileSync(log, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => z.array(z.string()).parse(JSON.parse(line)))
  return { status: run.status, stdout: run.stdout, stderr: run.stderr, calls }
}
