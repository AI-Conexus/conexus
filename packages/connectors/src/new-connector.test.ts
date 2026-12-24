import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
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

test('um corpo que não diz de onde veio reprova na conformidade', (t) => {
  const into = mkdtempSync(join(tmpdir(), 'new-connector-'))
  t.after(() => rmSync(into, { recursive: true }))
  symlinkSync(join(ROOT, 'node_modules'), join(into, 'node_modules'))
  assert.equal(run(COMMAND, 'origem', 'Origem', '--into', into).status, 0)
  const conta = join(into, 'origem/recordings/conta.json')
  const fake = join(into, 'origem/fake.ts')
  function conformanceWith(file: string, text: string): ReturnType<typeof run> {
    const before = existsSync(file) ? readFileSync(file, 'utf8') : null
    writeFileSync(file, text)
    const only = ['--test', '--test-name-pattern', 'where each body']
    const done = run(...only, join(into, 'origem/origem.test.ts'))
    if (before === null) rmSync(file)
    else writeFileSync(file, before)
    return done
  }
  const written = readFileSync(conta, 'utf8')
  assert.equal(conformanceWith(conta, written).status, 0)
  const double = readFileSync(fake, 'utf8')
  const unnamed = double.replace(/^ *recordings: new URL.*$/m, '')
  assert.notEqual(unnamed, double)
  for (const [file, text, why] of [
    [conta, written.replace(/^ *"writtenFrom".*$/m, ''), /conta\.json does not say what/],
    [conta, written.replace('writtenFrom', 'writenFrom'), /conta\.json does not say what/],
    [conta, written.replace('"documentation"', '"docs"'), /conta\.json does not say what/],
    [join(into, 'origem/recordings/nova.json'), '{ "body": {} }', /nova\.json does not say what/],
    [join(into, 'origem/recordings/nova.txt'), 'x', /nova\.txt is no recording/],
    [fake, unnamed, /expected object|unrecorded/],
  ] as const) {
    const refused = conformanceWith(file, text)
    assert.equal(refused.status, 1, `${file} passed`)
    assert.match(refused.stdout, why)
  }
})
