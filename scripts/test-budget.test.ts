import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { commit, git } from './ci-scope-lab.ts'
import { measure, newTestAt, report } from './test-budget.ts'

function tests(...names: string[]): string {
  return names.map((name) => `test('${name}', () => {})\n`).join('')
}
function lines(count: number): string {
  return 'export const a = 1\n'.repeat(count)
}
const SIX = ['a', 'b', 'c', 'd', 'e', 'f']

type Case = {
  change: string
  base?: Record<string, string>
  head: Record<string, string>
  counted: [added: number, removed: number]
  fresh: [name: string, explained: boolean][]
  warns: boolean
}

const CASES: Case[] = [
  {
    change: 'six tests beside little product code warn',
    head: { 'src/a.test.ts': tests(...SIX), 'src/a.ts': lines(10) },
    counted: [6, 0],
    fresh: SIX.map((name) => [name, false]),
    warns: true,
  },
  {
    change: 'six tests beside much product code do not',
    head: { 'src/a.test.ts': tests(...SIX), 'src/a.ts': lines(200) },
    counted: [6, 0],
    fresh: SIX.map((name) => [name, false]),
    warns: false,
  },
  {
    change: 'a test moved to another file is not new',
    base: { 'src/a.test.ts': tests('kept') },
    head: { 'src/a.test.ts': '', 'src/b.test.ts': tests('kept') },
    counted: [1, 1],
    fresh: [],
    warns: false,
  },
  {
    change: 'a name on the next line and a slow comment above are read',
    head: {
      'src/a.test.ts': "// slow: a real clock\n// of the server\ntest(\n  'waits',\n  run,\n)\n",
    },
    counted: [1, 0],
    fresh: [['waits', true]],
    warns: false,
  },
]

test('what a change adds: the counts, the new tests and the warning', () => {
  for (const { change, base = {}, head, counted, fresh, warns } of CASES) {
    const dir = mkdtempSync(join(tmpdir(), 'conexus-budget-'))
    try {
      git(dir, 'init', '-q')
      const from = commit(dir, { 'base.txt': 'base', ...base })
      const measured = measure(dir, from, commit(dir, head))
      assert.deepEqual([measured.added, measured.removed], counted, change)
      assert.deepEqual(
        measured.newTests.map(({ name, explained }) => [name, explained]),
        fresh,
        change,
      )
      assert.equal(report(measured).warns, warns, change)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

test('a template name stands for its rows, and a name that is only a value claims none', () => {
  const rows = [
    ['the ${theme} theme (1)', 'the dark theme (1)', true],
    ['the ${theme} theme (1)', 'the dark theme 1', false],
    ['${label}', 'anything', false],
  ] as const
  for (const [declared, ran, claimed] of rows) {
    const list = [{ file: 'a.test.ts', name: declared, explained: false }]
    assert.equal(newTestAt(list, 'a.test.ts', ran) !== undefined, claimed, `${declared} / ${ran}`)
  }
})
