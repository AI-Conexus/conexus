// Defect: the suite only grows, because a pull request adds tests where one that exists would serve
// and nothing shows it (testing T32).
// `node scripts/test-budget.ts --base <ref> [--head <ref>]` prints the tests added and removed and
// the test lines per product line, and warns above LIMITS; nothing here or there refuses. `--names` prints the
// new tests as one `new_tests=<json>` line: the `scope` job hands it to the test jobs, where
// scripts/test-reporter.ts times them and warns about a slow one with no `// slow: <why>` comment.
// The cases are proved in test-budget.test.ts.
// Revalidate by 2027-06-30, or when T32 changes.
import { resolve } from 'node:path'
import { option } from './cli.ts'
import { runCommand } from './command.ts'

/**
 * Measured on 2026-12-24 over the last 30 merged code pull requests: median 8 new tests, 14 with
 * ten or more, and these two warning limits, both passed, would have warned on a quarter to a third.
 */
export const LIMITS = { netTests: 5, testsPer100ProductLines: 3, slowNewTestMs: 3000 }

export type NewTest = { file: string; name: string; explained: boolean }

function quoted(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** The new test that ran as `name` in `file`; each `${…}` of a template name stands for any text. */
export function newTestAt(tests: NewTest[], file: string, name: string): NewTest | undefined {
  return tests.find((test) => {
    const parts = test.name.split(/\$\{[^}]*\}/)
    // A name that is only a value would claim every test of its file.
    if (test.file !== file || parts.join('').trim() === '') return false
    return new RegExp(`^${parts.map(quoted).join('.*')}$`).test(name)
  })
}

// A `test-*.ts` helper is test code; under scripts/ that name is a tool, such as this one's reporter.
const TEST_FILE =
  /\.(test|spec)\.tsx?$|^(?!scripts\/)(.*\/)?test-[^/]*\.tsx?$|(^|\/)(test_[^/]*|conftest)\.py$|^tests\/|\/tests\/|^apps\/web\/(sweep|parity|layout)[^/]*\.ts$/
const CODE_FILE = /\.(tsx?|py|sql|sh|yml)$/
const GENERATED = /recordings|\.gen\.|routeTree|meta\/|\.d\.ts$/
const DECLARATION = /^\s*(?:(?:it|test)(?:\.\w+)?\(\s*(?=['"`]|$)|(?:async )?def test_)/
const LITERAL = /^\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/

type Declared = { file: string; name: string | undefined; explained: boolean }
type Side = { added: boolean; file: string; line: number; text: string }

/** Every added and removed line of the code files, with its line number on its own side. */
function changedLines(diff: string): Side[] {
  const lines: Side[] = []
  let file = ''
  let before = 0
  let after = 0
  let header = false
  for (const text of diff.split('\n')) {
    if (text.startsWith('diff --git ')) header = true
    else if (header && /^(---|\+\+\+) [ab]\//.test(text)) file = text.slice(6)
    const hunk = /^@@ -(\d+)\S* \+(\d+)/.exec(text)
    if (hunk) {
      header = false
      before = Number(hunk[1])
      after = Number(hunk[2])
      continue
    }
    if (header || !CODE_FILE.test(file) || GENERATED.test(file)) continue
    if (text.startsWith('+')) lines.push({ added: true, file, line: after++, text: text.slice(1) })
    else if (text.startsWith('-'))
      lines.push({ added: false, file, line: before++, text: text.slice(1) })
  }
  return lines
}

/** A test is explained by `// slow: <why>` on its line or in the comments right above it. */
function explainedAt(source: string[], at: number): boolean {
  let above = at - 1
  while (above >= 0 && /^\s*\/\//.test(source[above] ?? '')) above--
  return source.slice(above + 1, at + 1).some((text) => /\/\/ slow: \S/.test(text))
}

export function measure(root: string, base: string, head: string) {
  function git(...args: string[]): string {
    return runCommand('git', args, { cwd: root })
  }
  const from = git('merge-base', base, head).trim()
  const lines = changedLines(git('diff', '--no-renames', '--no-color', '-U0', from, head))
  const sources = new Map<string, string[]>()
  function declared({ added, file, line, text }: Side): Declared {
    const commit = added ? head : from
    const key = `${commit}:${file}`
    const source = sources.get(key) ?? git('show', key).split('\n')
    sources.set(key, source)
    const opening = text.replace(DECLARATION, '')
    const name = LITERAL.exec(opening.trim() === '' ? (source[line] ?? '') : opening)?.[2]
    return {
      file,
      name: name?.replace(/\\(.)/g, '$1'),
      explained: added && explainedAt(source, line - 1),
    }
  }
  const tests = lines.filter(({ file, text }) => TEST_FILE.test(file) && DECLARATION.test(text))
  const added = tests.filter((test) => test.added).map(declared)
  const removed = tests.filter((test) => !test.added).map(declared)
  // A test whose name left somewhere else in the same change was moved or reindented, not written.
  const gone = removed.map((test) => test.name)
  const written = added.filter(({ name }) => {
    const at = gone.indexOf(name)
    if (at !== -1) gone.splice(at, 1)
    return at === -1
  })
  const addedLines = lines.filter((line) => line.added)
  const testLines = addedLines.filter(({ file }) => TEST_FILE.test(file)).length
  return {
    added: added.length,
    removed: removed.length,
    testLines,
    productLines: addedLines.length - testLines,
    newTests: written.flatMap<NewTest>(({ file, name, explained }) =>
      name === undefined || file.endsWith('.py') ? [] : [{ file, name, explained }],
    ),
  }
}

export function report(measured: ReturnType<typeof measure>): { text: string; warns: boolean } {
  const { added, removed, testLines, productLines } = measured
  const net = added - removed
  const per100 = productLines === 0 ? Number.POSITIVE_INFINITY : (100 * net) / productLines
  const warns = net > LIMITS.netTests && per100 > LIMITS.testsPer100ProductLines
  const ratio =
    productLines === 0
      ? ''
      : ` (${(testLines / productLines).toFixed(2)} test lines per product line)`
  const text = [
    `test-budget: ${added} tests added, ${removed} removed (net ${net})`,
    `test-budget: ${testLines} test lines added, ${productLines} product lines${ratio}`,
    `test-budget: seconds of the ${measured.newTests.length} new tests are in the summary of each test job`,
  ].join('\n')
  return { text, warns }
}

if (import.meta.main) {
  const base = option('--base')
  if (base === undefined) {
    console.error('test-budget: --base <ref> is required')
    process.exit(2)
  }
  const measured = measure(resolve(option('--root') ?? '.'), base, option('--head') ?? 'HEAD')
  if (process.argv.includes('--names')) {
    console.log(`new_tests=${JSON.stringify(measured.newTests)}`)
  } else {
    const { text, warns } = report(measured)
    console.log(text)
    if (warns) {
      const message = `More than ${LIMITS.netTests} net tests and ${LIMITS.testsPer100ProductLines} per 100 product lines: say why in one line of the pull request body (testing T32).`
      console.log(
        `${process.env.GITHUB_ACTIONS === 'true' ? '::warning::' : 'warning: '}${message}`,
      )
    }
  }
}
