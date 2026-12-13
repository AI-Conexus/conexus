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
  const failed = await run({ burstCallThrowsAt: 21 })
  assert.equal(failed.findings.burstStoppedByOtherAnswer, true)
  assert.equal(failed.files.includes('findings.json'), true, 'the session went on to its end')
})

test('uma chamada que falha no mesmo lote da cota não leva a recusa-cota embora', async () => {
  const done = await run({ burstCallThrowsAt: 102 })
  assert.equal(rawsOf(done.out).find((raw) => raw.case === 'recusa-cota')?.status, 403)
  assert.equal(done.findings.quotaRefusalObtained, true)
})

test('uma resposta 500 com motivo de cota não é cota, e a rajada para na primeira recusa de cota', async () => {
  const odd = await run({ quotaAs500: true })
  const raws = rawsOf(odd.out)
  assert.equal(raws.find((raw) => raw.case === 'medida-recusa-rajada')?.status, 500)
  assert.equal(
    raws.some((raw) => raw.case === 'recusa-cota'),
    false,
  )
  assert.ok(
    odd.said.some((line) => line.includes('medida-recusa-rajada.raw.json')),
    'the hint to read it',
  )
  const done = await run()
  const reads = done.world.seen.filter((request) =>
    /\/messages\/[^/]+$/.test(new URL(request.url).pathname),
  ).length
  assert.ok(reads < 125, `no read after the first quota refusal (${reads})`)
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
    const keys = join(out, 'keys.json')
    const redirect = 'http://localhost:8765/integrations/return'
    writeFileSync(
      keys,
      JSON.stringify({ web: { client_id: 'a', client_secret: 'b', redirect_uris: [redirect] } }),
    )
    const args = ['--connector', 'gmail', '--case', 'nada', '--keys', keys, '--out', out]
    const run = spawnSync(process.execPath, [script, ...args])
    assert.notEqual(run.status, 0)
    assert.match(run.stderr.toString(), /expected one of|Invalid option/i, 'refused for its case')
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})

test('a pasta da Agenda guarda as gravações das duas sessões: gravar sem limpar não apaga nada', () => {
  const folder = mkdtempSync(join(tmpdir(), 'agenda-saved-'))
  try {
    writeFileSync(join(folder, 'conta.json'), '{}')
    const [one] = swappedGmailSession([rawOf('eventos-vazia')], GMAIL)
    assert.equal(saveRecordings(folder, one === undefined ? [] : [one], false), 1)
    assert.equal(existsSync(join(folder, 'conta.json')), true)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('o comando grava as gravações do Gmail limpando as velhas, e as da Agenda sem limpar', () => {
  const script = join(import.meta.dirname, 'record-connector.ts')
  for (const [connector, clears] of [
    ['gmail', true],
    ['google-agenda', false],
  ] as const) {
    const raws = mkdtempSync(join(tmpdir(), 'raws-'))
    const into = mkdtempSync(join(tmpdir(), 'into-'))
    try {
      writeFileSync(join(into, 'caso-de-outra-sessao.json'), '{}')
      const raw = {
        case: 'conta',
        method: 'GET',
        path: '/x',
        query: {},
        status: 200,
        body: { a: 'b' },
        recordedAt: '2026-12-12',
      }
      writeFileSync(join(raws, 'conta.raw.json'), JSON.stringify(raw))
      const done = spawnSync(process.execPath, [
        script,
        '--connector',
        connector,
        '--swap',
        '--out',
        raws,
        '--into',
        into,
      ])
      assert.equal(done.status, 0, done.stderr.toString())
      assert.equal(existsSync(join(into, 'conta.json')), true)
      assert.equal(existsSync(join(into, 'caso-de-outra-sessao.json')), !clears, connector)
    } finally {
      rmSync(raws, { recursive: true, force: true })
      rmSync(into, { recursive: true, force: true })
    }
  }
})

test('gravar de novo apaga as gravações da sessão anterior, e uma troca vazia não apaga nada', () => {
  const folder = mkdtempSync(join(tmpdir(), 'gmail-saved-'))
  try {
    writeFileSync(join(folder, 'caso-velho.json'), '{}')
    const [one] = swappedGmailSession([rawOf('conta')], GMAIL)
    assert.equal(saveRecordings(folder, [], true), 0)
    assert.equal(existsSync(join(folder, 'caso-velho.json')), true)
    assert.equal(saveRecordings(folder, one === undefined ? [] : [one], true), 1)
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
