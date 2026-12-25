// The server's tests run three files side by side: a runner has 4 vCPU and one file at a time left
// three of them idle. The files that change the roles of the whole PostgreSQL server (SERVER_WIDE in
// server-shards.ts) run one at a time after the others: a database of its own isolates no file from
// that. `server-test.ts <options> <files>` takes the command line of test-run.ts and calls it twice.
// Proved in server-test.test.ts.
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { SERVER_WIDE } from './server-shards.ts'

const RUN = resolve(import.meta.dirname, 'test-run.ts')

/**
 * The `test-run` calls for a command line: the files that share the server, then the ones that do
 * not. A call with no file is left out, since `node --test` with none runs every file it finds.
 */
export function runsOf(args: string[]): string[][] {
  const options = args.filter((arg) => arg.startsWith('-'))
  const files = args.filter((arg) => !arg.startsWith('-'))
  if (files.length === 0) throw new Error('server-test: no test file')
  const together = files.filter((file) => !SERVER_WIDE.includes(file))
  const alone = files.filter((file) => SERVER_WIDE.includes(file))
  return [
    together.length === 0 ? [] : [...options, ...together],
    // Node takes the last value of an option given twice.
    alone.length === 0 ? [] : [...options, '--test-concurrency=1', ...alone],
  ].filter((run) => run.length > 0)
}

/** Every call runs, even after one fails: a shard reports every red file. The first red one decides. */
export function statusOf(runs: string[][], run: (args: string[]) => number): number {
  return runs.map(run).find((status) => status !== 0) ?? 0
}

function testRun(args: string[]): number {
  return spawnSync(process.execPath, [RUN, ...args], { stdio: 'inherit' }).status ?? 1
}

if (import.meta.main) process.exit(statusOf(runsOf(process.argv.slice(2)), testRun))
