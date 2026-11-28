// Defect: a feature ships lines its tests do not pin, or a function it touches grows past what a
// reader holds (testing T27, code C77). `quality.ts [<base>]` runs, on the lines the work adds
// against <base> (default origin/main): Biome cognitive complexity on the functions it touches.
// `--mutate` also runs Stryker mutation on the packages that have a stryker.config.json, a manual
// opt-in for one file at a time; `--fast` is an accepted no-op, as CI passes it. Flags and base
// come in any order and an unknown flag is refused. `--tests <file>,...` names the server tests that
// own the changed code when the change and the files beside it do not. Mutation is accounting, not a threshold: survivors print and the
// builder or reviewer answers each one. The complexity refusals are proved in quality.test.ts.
// Revalidate by 2027-04-27, or when Stryker or Biome change what they report.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { runCommand } from './command.ts'
import type { Changed } from './quality-changes.ts'
import { changedLines, isSource, writeAt } from './quality-changes.ts'
import type { Row } from './quality-complexity.ts'
import { complexityRows, fails } from './quality-complexity.ts'
import { mutable, mutate, owners } from './quality-mutation.ts'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    fast: { type: 'boolean' },
    mutate: { type: 'boolean' },
    root: { type: 'string' },
    tests: { type: 'string' },
  },
})
const root = resolve(values.root ?? '.')
const withMutation = values.mutate === true
const base = positionals[0] ?? 'origin/main'
const scratch = mkdtempSync(join(tmpdir(), 'conexus-quality-'))
const failures: string[] = []

function git(...args: string[]): string {
  return runCommand('git', args, { cwd: root }).trim()
}

function complexityLine(row: Row): string {
  const before = row.base === undefined ? 'new' : String(row.base)
  return `  ${row.file}:${row.line} ${row.name}: ${before} -> ${row.head}`
}

function reportMutation(args: { sources: Changed; all: Changed }): void {
  const { sources, all } = args
  const { run, skipped } = mutable(root, sources)
  for (const pkg of skipped)
    console.log(`mutation: ${pkg} has no Stryker configuration, not mutated`)
  for (const pkg of run) {
    const tests = values.tests?.split(',') ?? owners({ root, changed: all, sources, pkg })
    const result = mutate({ root, pkg, sources, tests })
    console.log(`mutation: ${pkg}, ${result.mutants} mutants, ${result.survivors.length} survived`)
    console.log(
      `  tests: ${result.tests.length === 0 ? 'every vitest file' : result.tests.join(' ')}`,
    )
    for (const s of result.survivors) {
      const replacement = s.replacement.replace(/\s+/g, ' ')
      const shown = replacement.length > 100 ? `${replacement.slice(0, 100)}...` : replacement
      console.log(`  ${s.file}:${s.line} ${s.mutator} -> ${shown}`)
    }
  }
}

try {
  const point = git('merge-base', base, 'HEAD')
  const { lines: all, renames } = changedLines(root, point)
  const sources: Changed = new Map([...all].filter(([file]) => isSource(file)))
  console.log(`quality: ${sources.size} changed source files against ${point.slice(0, 7)}`)
  const baseFiles = join(scratch, 'base-files')
  mkdirSync(baseFiles)
  writeAt({ root, ref: point, files: [...sources.keys()], renames, dir: baseFiles })
  const rows = complexityRows({ root, changed: sources, baseDir: baseFiles, scratch })
  console.log(rows.length === 0 ? 'complexity: no touched function above 1' : 'complexity:')
  for (const row of rows) console.log(complexityLine(row))
  failures.push(
    ...rows.filter(fails).map((r) => `complexity: ${r.file}:${r.line} ${r.name} is ${r.head}`),
  )
  if (withMutation) reportMutation({ sources, all })
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
for (const failure of failures) console.error(`quality: ${failure}`)
process.exit(failures.length === 0 ? 0 : 1)
