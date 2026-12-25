// Defect: a suite that ran zero tests reports green, a skipped test hides without saying why
// (testing T4), and a line a test process prints outside the log format reaches nobody (code C50,
// C54): a library that prints by itself, such as better-call's `# SERVER_ERROR`, or a Node warning.
// And a suite gets slow one new test at a time (testing T32): a test that CONEXUS_NEW_TESTS names
// (scripts/test-budget.ts) and that takes too long with no `// slow: <why>` is warned about, never
// refused, and the run prints the seconds of the new tests it ran.
// Everything else is the spec reporter's output. A spawned Hub's pipes reach no reporter, so
// `startHub` in apps/server/src/platform/test-database.ts holds the same line rule for them, both
// through `parseLogLine` in scripts/log-line.ts.
// The refusals are proved by planting each one in test-reporter.test.ts.
// When GITHUB_STEP_SUMMARY names a file, the run also appends its slowest tests there, so a slow
// run shows where its time went; the test "a lista dos mais lentos" holds that. It appends and
// prints the time of each test file too: scripts/server-shards.ts reads those lines from a job's
// log to balance the shards (test "o tempo de cada arquivo"). A test that a shared runner registers
// (runDataConformance in packages/hub-api) reports the runner as its file, not the file that ran it;
// with one file at a time, the time of such a runner goes to the file whose summary follows it
// (test "o tempo de um corredor compartilhado").
// When CONEXUS_FAILURES_FILE names a file, each failed test is appended there as one JSON line, for
// scripts/test-run.ts to decide on the second run; the second run (CONEXUS_TEST_ATTEMPT) prints no
// file table, since its times are not the files'.
// Revalidate by 2027-04-13, or when Node changes the test event stream.
import { appendFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { Readable } from 'node:stream'
import type { TestEvent } from 'node:test/reporters'
import { spec } from 'node:test/reporters'
import { parseLogLine } from './log-line.ts'
import type { NewTest } from './test-budget.ts'
import { LIMITS, newTestAt } from './test-budget.ts'

const SLOWEST = 10
const ROOT = resolve(import.meta.dirname, '..')

type Timed = { name: string; file: string; ms: number }

function slowestTable(timed: Timed[], total: number): string {
  const rows = timed
    .toSorted((a, b) => b.ms - a.ms)
    .slice(0, SLOWEST)
    .map(
      (test) =>
        `| ${(test.ms / 1000).toFixed(1)} | ${test.file} | ${test.name.replaceAll('|', '\\|')} |`,
    )
  return [
    `### Slowest tests of ${process.env.npm_package_name ?? 'the run'}: ${(total / 1000).toFixed(0)} s in all`,
    '',
    '| Seconds | File | Test |',
    '| ---: | --- | --- |',
    ...rows,
    '',
    '',
  ].join('\n')
}

function filesTable(files: Map<string, number>): string {
  const rows = [...files].toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  return [
    `### Test files of ${process.env.npm_package_name ?? 'the run'}`,
    '',
    '| Seconds | File |',
    '| ---: | --- |',
    ...rows.map(([file, ms]) => `| ${(ms / 1000).toFixed(1)} | ${file} |`),
    '',
    '',
  ].join('\n')
}

/** The time under a file that no run queued, a shared runner's, goes to the file that just ended. */
function moveRunners(files: Map<string, number>, queued: Set<string>, ran: string): void {
  for (const [key, ms] of [...files].filter(([key]) => !queued.has(key))) {
    files.delete(key)
    files.set(ran, (files.get(ran) ?? 0) + ms)
  }
}

/**
 * Prints the seconds of the tests that ran among those CONEXUS_NEW_TESTS names, and warns about a
 * slow one that does not say why. It never fails the run.
 */
function reportNewTests(timed: Timed[], summary: string | undefined): void {
  const named: NewTest[] = JSON.parse(process.env.CONEXUS_NEW_TESTS || '[]')
  const annotation = process.env.GITHUB_ACTIONS === 'true' ? '::warning::' : 'warning: '
  const seconds: number[] = []
  for (const ran of timed) {
    const added = newTestAt(named, relative(ROOT, resolve(ran.file)), ran.name)
    if (added === undefined) continue
    seconds.push(ran.ms / 1000)
    if (ran.ms > LIMITS.slowNewTestMs && !added.explained) {
      process.stdout.write(
        `${annotation}slow-new-test: ${added.file}: ${ran.name}: ${(ran.ms / 1000).toFixed(1)} s; make it faster or say why in a \`// slow: <why>\` comment above it (testing T32)\n`,
      )
    }
  }
  if (seconds.length === 0) return
  const total = seconds.reduce((sum, each) => sum + each, 0)
  const line = `New tests of ${process.env.npm_package_name ?? 'the run'}: ${seconds.length}, ${total.toFixed(1)} s\n\n`
  process.stdout.write(line)
  if (summary !== undefined) appendFileSync(summary, line)
}

type Started = Map<string, { name: string; parent: number }>

function chainOf(started: Started, file: string, id: number): string[] {
  const names: string[] = []
  for (let at = started.get(`${file}#${id}`); at !== undefined; ) {
    names.unshift(at.name)
    at = at.parent === 0 ? undefined : started.get(`${file}#${at.parent}`)
  }
  return names
}

function recordFailure(
  file: string,
  event: TestEvent & { type: 'test:fail' },
  started: Started,
): void {
  const path = process.env.CONEXUS_FAILURES_FILE
  const { name, details, testId } = event.data
  if (path === undefined || Reflect.get(details.error, 'failureType') === 'subtestsFailed') return
  const names = chainOf(started, event.data.file ?? '', testId ?? 0)
  appendFileSync(
    path,
    `${JSON.stringify({
      file,
      name,
      names: names.length > 0 ? names : [name],
      whole: isFileEvent(event.data) ? 'file' : details.type === 'suite' ? 'suite' : undefined,
    })}\n`,
  )
}

/** Node names a file's own event with the path it was given, relative or not, and sets `file` absolute. */
function isFileEvent({ name, file }: { name: string; file?: string }): boolean {
  return file !== undefined && resolve(name) === file
}

function isLogLine(line: string): boolean {
  return parseLogLine(line) !== undefined
}

async function* watched(source: AsyncIterable<TestEvent>): AsyncGenerator<TestEvent, void> {
  const pending = new Map<string, string>()
  const started: Started = new Map()
  const timed: Timed[] = []
  const files = new Map<string, number>()
  const queued = new Set<string>()
  for await (const event of source) {
    if (event.type === 'test:stdout' || event.type === 'test:stderr') {
      const key = `${event.type} ${event.data.file ?? ''}`
      const lines = `${pending.get(key) ?? ''}${event.data.message}`.split('\n')
      pending.set(key, lines.pop() ?? '')
      for (const line of lines.filter((text) => text.trim() !== '')) {
        if (!isLogLine(line)) {
          process.stderr.write(`raw-output: ${event.data.file ?? ''}: ${line}\n`)
          process.exitCode = 1
        }
      }
    }
    if (event.type === 'test:enqueue' && isFileEvent(event.data)) {
      queued.add(relative(process.cwd(), event.data.file ?? ''))
    }
    if (event.type === 'test:start') {
      const { file, testId, parentId, name } = event.data
      started.set(`${file ?? ''}#${testId}`, { name, parent: parentId ?? 0 })
    }
    if (event.type === 'test:fail')
      recordFailure(relative(process.cwd(), event.data.file ?? ''), event, started)
    if (event.type === 'test:pass' || event.type === 'test:fail') {
      const { name, file, details } = event.data
      if (details.type !== 'suite' && !isFileEvent(event.data)) {
        timed.push({ name, file: relative(process.cwd(), file ?? ''), ms: details.duration_ms })
      }
      if (event.data.nesting === 0 && !isFileEvent(event.data)) {
        const key = relative(process.cwd(), file ?? '')
        files.set(key, (files.get(key) ?? 0) + details.duration_ms)
      }
    }
    if (event.type === 'test:pass' && event.data.skip !== undefined && event.data.skip !== false) {
      const reason = typeof event.data.skip === 'string' ? event.data.skip : ''
      if (!reason.startsWith('opt-in:')) {
        process.stderr.write(`skip-without-opt-in: ${event.data.name}\n`)
        process.exitCode = 1
      }
    }
    if (event.type === 'test:pass' && isFileEvent(event.data)) {
      process.stderr.write(`zero-tests: no test ran in ${event.data.file}\n`)
      process.exitCode = 1
    }
    if (event.type === 'test:summary' && event.data.file !== undefined) {
      moveRunners(files, queued, relative(process.cwd(), event.data.file))
    }
    if (
      event.type === 'test:summary' &&
      event.data.file === undefined &&
      event.data.counts.tests === 0
    ) {
      process.stderr.write(`zero-tests: no test ran\n`)
      process.exitCode = 1
    }
    if (event.type === 'test:summary' && event.data.file === undefined) {
      const summary = process.env.GITHUB_STEP_SUMMARY
      reportNewTests(timed, summary)
      if (summary !== undefined && timed.length > 0) {
        appendFileSync(summary, slowestTable(timed, event.data.duration_ms))
        if (process.env.CONEXUS_TEST_ATTEMPT === undefined) {
          const table = filesTable(files)
          appendFileSync(summary, table)
          process.stdout.write(table)
        }
      }
    }
    yield event
  }
  for (const [key, rest] of pending) {
    if (rest.trim() !== '' && !isLogLine(rest)) {
      process.stderr.write(`raw-output: ${key}: ${rest}\n`)
      process.exitCode = 1
    }
  }
}

export default async function* testReporter(source: AsyncIterable<TestEvent>) {
  yield* Readable.from(watched(source)).compose(spec())
}
