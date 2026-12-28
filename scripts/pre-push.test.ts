// The pre-push hook is turned on by `prepare` and refuses a push whose changed files fail lint.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { z } from 'zod'
import { folder } from './github-lab.ts'

const ROOT = resolve(import.meta.dirname, '..')
const HOOK = join(ROOT, '.githooks/pre-push')
const Manifest = z.object({ scripts: z.record(z.string(), z.string()) })

/** A clone-like repository with this one's hook, Biome settings and packages. */
function pushed(source: string) {
  const dir = folder()
  // A clean repository: no hooks or settings handed down by whoever runs this test.
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_COUNT: '0' }
  delete env.GIT_CONFIG_PARAMETERS
  function git(...args: string[]): void {
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      cwd: dir,
      env,
      timeout: 120_000,
    })
  }
  symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'))
  mkdirSync(join(dir, 'scripts'))
  copyFileSync(join(ROOT, 'biome.json'), join(dir, 'biome.json'))
  for (const file of readdirSync(join(ROOT, 'scripts')).filter((name) => name.endsWith('.grit'))) {
    copyFileSync(join(ROOT, 'scripts', file), join(dir, 'scripts', file))
  }
  writeFileSync(join(dir, '.gitignore'), 'node_modules\n')
  git('init', '-q', '-b', 'main')
  git('add', '.')
  git('commit', '-q', '-m', 'base')
  git('update-ref', 'refs/remotes/origin/main', 'HEAD')
  git('checkout', '-q', '-b', 'topic')
  writeFileSync(join(dir, 'scripts/changed.ts'), source)
  git('add', '.')
  git('commit', '-q', '-m', 'change')
  return spawnSync('sh', [HOOK], { cwd: dir, env, encoding: 'utf8', timeout: 120_000 })
}

test('o pre-push recusa um arquivo mudado que o lint reprova', () => {
  const run = pushed('debugger\n')
  assert.equal(run.status, 1, run.stdout + run.stderr)
  assert.match(run.stdout + run.stderr, /noDebugger/)
})

test('o pre-push passa um arquivo mudado sem erro de lint', () => {
  const run = pushed('export const answer = 42\n')
  assert.equal(run.status, 0, run.stdout + run.stderr)
})

test('o hook é executável e o `prepare` aponta o git para a pasta dele', () => {
  assert.ok(statSync(HOOK).mode & 0o111)
  const manifest = readFileSync(join(ROOT, 'package.json'), 'utf8')
  const { scripts } = Manifest.parse(JSON.parse(manifest))
  assert.equal(scripts.prepare, 'git config core.hooksPath .githooks || true')
})
