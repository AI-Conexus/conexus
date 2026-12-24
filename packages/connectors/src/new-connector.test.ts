import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const ROOT = join(import.meta.dirname, '../../..')
const COMMAND = join(ROOT, 'packages/connectors/scripts/new-connector.ts')

function run(...args: string[]) {
  // No environment: inside a test run, NODE_TEST_CONTEXT makes a nested `node --test` run nothing.
  return spawnSync(process.execPath, args, { encoding: 'utf8', env: {} })
}

test('o comando faz uma pasta que passa na conformidade e recusa o que não serve', (t) => {
  const into = mkdtempSync(join(tmpdir(), 'new-connector-'))
  t.after(() => rmSync(into, { recursive: true }))
  symlinkSync(join(ROOT, 'node_modules'), join(into, 'node_modules'))

  const made = run(COMMAND, 'agenda-2-teste', 'Agenda & Teste', '--into', into)
  assert.equal(made.status, 0, made.stderr)
  // What `record-connector` writes as `service` is the connector's name, not an address.
  const recordings = join(into, 'agenda-2-teste/recordings')
  for (const file of readdirSync(recordings)) {
    const recorded = JSON.parse(readFileSync(join(recordings, file), 'utf8'))
    writeFileSync(
      join(recordings, file),
      JSON.stringify({ ...recorded, service: 'Agenda & Teste' }),
    )
  }
  const conformance = run('--test', join(into, 'agenda-2-teste/agenda-2-teste.test.ts'))
  assert.equal(conformance.status, 0, conformance.stdout)
  assert.match(conformance.stdout, /agenda-2-teste/)
  // A new connector starts from no real answer: the conformance names each body not yet recorded.
  assert.match(
    conformance.stdout,
    /written from the documentation, to record at gate 2: conta\.json, recusa-app\.json/,
  )

  for (const [args, why] of [
    [['agenda-2-teste', 'Agenda'], /exists already/],
    [['Agenda', 'Agenda'], /is no id/],
    [['agenda', "D'Agenda"], /is no name/],
    [['agenda', ' '], /is no name/],
    [['agenda'], /usage:/],
    [['--help'], /^new-connector: usage:/],
  ] as const) {
    const refused = run(COMMAND, ...args, '--into', into)
    assert.equal(refused.status, 1, args.join(' '))
    assert.match(refused.stderr, why)
  }
})
