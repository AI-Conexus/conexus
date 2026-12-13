import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { followUp, rawsOf, removeRawFolders, run } from './record-gmail-fake.ts'
import { swappedGmailSession } from './record-gmail-swap.ts'
import { assertCaseFits, saveRecordings } from './record-google-run.ts'

after(removeRawFolders)

const GMAIL = { id: 'gmail', name: 'Gmail' }

test('um 429 de cota (User-rate limit) também é recusa-cota, e uma chamada que falha não derruba a sessão', async () => {
  const quota = await run({ quotaAs429: true })
  const raws = rawsOf(quota.out)
  assert.equal(raws.find((raw) => raw.case === 'recusa-cota')?.status, 429)
  assert.equal(
    raws.some((raw) => raw.case === 'medida-recusa-rajada'),
    false,
  )
  const failed = await run({ burstCallThrows: true })
  assert.equal(failed.findings.burstStoppedByOtherAnswer, true)
  assert.equal(failed.files.includes('findings.json'), true, 'the session went on to its end')
})

test('um mensagens-1 recusado diz o estado, e não que faltam e-mails', async () => {
  await assert.rejects(run({ listStatus: 500 }), /mensagens-1 answered 500/)
})

test('um passo seguinte com a renovação recusada diz isso, e o arquivo da chave some mesmo assim', async () => {
  const done = await run()
  done.world.refuseRenewals()
  const state = join(done.out, 'pagetoken.state.json')
  assert.equal(await followUp(done, '24h'), 'renewal-refused')
  assert.equal(existsSync(state), false, 'the renewal key goes even when the step fails')
  const file = JSON.parse(readFileSync(join(done.out, 'pagetoken.follow-up.json'), 'utf8'))
  assert.deepEqual(file, { '24h': 'renewal-refused' })
})

test('--case só vale para o Gmail, com o nome do passo, e nunca com --swap', () => {
  assert.doesNotThrow(() =>
    assertCaseFits({ connector: 'gmail', case: 'pagetoken-2h', swap: false }),
  )
  for (const bad of [
    { connector: 'gmail', case: 'nada', swap: false },
    { connector: 'gmail', case: 'pagetoken-2h', swap: true },
    { connector: 'google-agenda', case: 'pagetoken-2h', swap: false },
  ])
    assert.throws(() => assertCaseFits(bad))
  const script = join(import.meta.dirname, 'record-connector.ts')
  const out = mkdtempSync(join(tmpdir(), 'gmail-case-'))
  try {
    const run = spawnSync(process.execPath, [
      script,
      '--connector',
      'gmail',
      '--case',
      'nada',
      '--out',
      out,
    ])
    assert.notEqual(run.status, 0)
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})

test('gravar de novo apaga as gravações da sessão anterior, e uma troca vazia não apaga nada', () => {
  const folder = mkdtempSync(join(tmpdir(), 'gmail-saved-'))
  try {
    writeFileSync(join(folder, 'caso-velho.json'), '{}')
    const [one] = swappedGmailSession([rawOf('conta')], GMAIL)
    assert.equal(saveRecordings(folder, []), 0)
    assert.equal(existsSync(join(folder, 'caso-velho.json')), true)
    assert.equal(saveRecordings(folder, one === undefined ? [] : [one]), 1)
    assert.equal(existsSync(join(folder, 'caso-velho.json')), false)
    assert.equal(existsSync(join(folder, 'conta.json')), true)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

function rawOf(name: string) {
  return {
    case: name,
    method: 'GET',
    path: '/x',
    query: {},
    status: 200,
    body: { a: 'b' },
    recordedAt: '2026-12-12',
  }
}
