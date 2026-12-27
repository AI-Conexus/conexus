// Defect: `node --test --test-shard=N/6` splits the server's test files by their order, not by their
// time, so the jobs took 181 to 437 s and the slowest held every pull request. Here the files go
// to the lightest shard longest first, by the seconds in server-test-seconds.json plus each file's
// start; a file the record lacks weighs the average of the others. `server-shards.ts 2/6` prints the files of the second shard
// of six, one per line and relative to apps/server, where `pnpm test` runs; `all` prints every file
// and `never` the files with a case that gets no second run (rerun-exempt.ts).
// `server-shards.ts --record <log>...` rewrites the record from the "Test files" tables that
// scripts/test-reporter.ts prints in the log of each shard's job: run it on the server jobs' logs of
// several recent runs of the merge queue (`gh api repos/<owner>/<repo>/actions/jobs/<id>/logs`), since
// a file takes a third longer on a slow runner and the record keeps each file's median. A file added
// after the record weighs the average, so the record drifts until it is written again.
// `server-shards.ts --count` prints how many shards the `server` job of ci.yml needs: the rule of that
// job is a timeout of twice a shard's usual time, so a shard may carry half the timeout, and the count
// is the seconds of every file (weighed as above) over that half, rounded up. The matrix of the `server` job
// is held at or above it by server-shards.test.ts.
// A shard runs its files SERVER_CONCURRENCY at a time (server-test.ts), so a record taken that way
// holds seconds that overlap, and a SERVER_WIDE file, which runs alone after them, weighs that many
// times its seconds.
// The assignment and the count are proved in server-shards.test.ts.
// Revalidate by 2027-04-20, or when the shards drift apart again.
import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { neverFiles } from './rerun-exempt.ts'

const RECORD = join(import.meta.dirname, 'server-test-seconds.json')
const USAGE = 'usage: server-shards.ts <index>/<total> | all | never | --count | --record <log>...'
const Seconds = z.record(z.string(), z.number().positive())
// The record holds a file's tests; its process start and module load come on top, about 1.7 s a file
// in CI with the compile cache (run 40091617511: 1321 s of steps for 1100 s of file time, 127 files).
const FILE_START_SECONDS = 1.7
// The `timeout-minutes` of the `server` job in ci.yml, which server-shards.test.ts holds equal.
export const SERVER_TIMEOUT_MINUTES = 14
export const SERVER_CONCURRENCY = 3
/**
 * The files that change the roles of the whole PostgreSQL server, which no database of a test
 * isolates: `migrate.test.ts` sets and clears the passwords of the Hub's logins, and
 * `isolation.test.ts` takes a membership from `hub_runtime`. They run one at a time.
 */
export const SERVER_WIDE = [
  'src/infra/database/isolation.test.ts',
  'src/infra/database/migrate.test.ts',
]

/** A file's seconds with its start; a file the record lacks weighs the average of the others. */
function weightsOf(files: string[], seconds: Record<string, number>): (file: string) => number {
  const known = files.flatMap((file) => seconds[file] ?? [])
  const average = known.length === 0 ? 1 : known.reduce((a, b) => a + b, 0) / known.length
  return (file) =>
    ((seconds[file] ?? average) + FILE_START_SECONDS) *
    (SERVER_WIDE.includes(file) ? SERVER_CONCURRENCY : 1)
}

/** The shards that keep each one within half the timeout, the usual time its rule asks of it. */
export function shardCount(
  files: string[],
  seconds: Record<string, number>,
  timeoutMinutes: number,
): number {
  const weight = weightsOf(files, seconds)
  const total = files.reduce((sum, file) => sum + weight(file), 0)
  return Math.max(1, Math.ceil(total / (SERVER_CONCURRENCY * ((timeoutMinutes * 60) / 2))))
}

/** Each file goes, heaviest first, to the shard with the least seconds so far. */
export function shardsOf(
  files: string[],
  seconds: Record<string, number>,
  total: number,
): string[][] {
  const weight = weightsOf(files, seconds)
  const shards = Array.from({ length: total }, (): { files: string[]; load: number } => ({
    files: [],
    load: 0,
  }))
  const heaviest = files.toSorted((a, b) => weight(b) - weight(a) || a.localeCompare(b))
  for (const file of heaviest) {
    const lightest = shards.reduce((least, shard) => (shard.load < least.load ? shard : least))
    lightest.files.push(file)
    lightest.load += weight(file)
  }
  return shards.map((shard) => shard.files.toSorted())
}

/** The test files of `shard`, `<index>/<total>` or `all`, relative to the folder it is run in. */
export function filesOf(shard: string): string[] {
  const files = globSync('src/**/*.test.ts', { cwd: process.cwd() }).toSorted()
  if (shard === 'all') return files
  // A pull request that does not reach the server (ci.yml) runs these alone, in one shard.
  if (shard === 'never') {
    const never = neverFiles('apps/server')
    return files.filter((file) => never.includes(file))
  }
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(shard)
  const index = Number(match?.[1])
  const total = Number(match?.[2])
  if (match === null || index > total) throw new Error(USAGE)
  const seconds = Seconds.parse(JSON.parse(readFileSync(RECORD, 'utf8')))
  return shardsOf(files, seconds, total)[index - 1] ?? []
}

/**
 * The seconds of each file in the "Test files" tables of logs (`| 12.3 | src/features/a.test.ts |`): the
 * median of its rows, so that one slow runner does not set a file's weight.
 */
export function secondsIn(logs: string[]): Record<string, number> {
  const rows = new Map<string, number[]>()
  for (const log of logs) {
    for (const line of log.split('\n')) {
      const [, seconds, file] = /\| (\d+(?:\.\d+)?) \| (\S+\.test\.ts) \|\s*$/.exec(line) ?? []
      if (file !== undefined) rows.set(file, [...(rows.get(file) ?? []), Number(seconds)])
    }
  }
  return Object.fromEntries([...rows].map(([file, seconds]) => [file, median(seconds)]))
}

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b)
  const half = (sorted.length - 1) / 2
  const middle = ((sorted[Math.floor(half)] ?? 0) + (sorted[Math.ceil(half)] ?? 0)) / 2
  // The record refuses a zero, which the table prints for a file of less than 0.05 s.
  return Math.max(Math.round(middle * 10) / 10, 0.1)
}

function main(): void {
  const [first, ...rest] = process.argv.slice(2)
  if (first === '--record') {
    if (rest.length === 0) throw new Error(USAGE)
    const seconds = secondsIn(rest.map((log) => readFileSync(log, 'utf8')))
    const sorted = Object.fromEntries(
      Object.entries(seconds).toSorted(([a], [b]) => a.localeCompare(b)),
    )
    writeFileSync(RECORD, `${JSON.stringify(sorted, null, 2)}\n`)
    return
  }
  if (first === '--count' && rest.length === 0) {
    const seconds = Seconds.parse(JSON.parse(readFileSync(RECORD, 'utf8')))
    return void console.log(shardCount(filesOf('all'), seconds, SERVER_TIMEOUT_MINUTES))
  }
  if (first === undefined || rest.length > 0) throw new Error(USAGE)
  console.log(filesOf(first).join('\n'))
}

if (import.meta.main) main()
