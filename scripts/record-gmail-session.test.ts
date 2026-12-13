import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { APP, followUp, rawsOf, removeRawFolders, run } from './record-gmail-fake.ts'
import { swappedGmailSession } from './record-gmail-swap.ts'
import { rawsIn } from './record-google-agenda-wire.ts'

after(removeRawFolders)

const GMAIL = { id: 'gmail', name: 'Gmail' }

// The cases of the card #2223 ("O teste, como comportamento"), copied from it: the session records
// these and no other, so a case the card drops cannot come back unnoticed.
const CARD_CASES = [
  ...['conta', 'troca', 'renovacao', 'renovacao-2'],
  ...['mensagens-1', 'mensagens-2', 'mensagens-janela', 'mensagens-vazia'],
  ...['mensagem-texto', 'mensagem-html', 'mensagem-anexo', 'mensagem-anexo-no-corpo'],
  ...['rotulos', 'perfil', 'recusa-sem-ler', 'recusa-id-inexistente', 'recusa-cota'],
  ...['recusa-chave-errada', 'recusa-codigo', 'recusa-segredo', 'recusa-renovacao'],
]

test('a sessão grava exatamente os casos do cartão, com os estados certos', async () => {
  const done = await run()
  const raws = rawsOf(done.out)
  const status = Object.fromEntries(raws.map((raw) => [raw.case, raw.status]))
  assert.deepEqual(
    raws
      .map((raw) => raw.case)
      .filter((name) => !name.startsWith('medida-'))
      .sort(),
    [...CARD_CASES].sort(),
  )
  const refused = new Map([
    ['recusa-sem-ler', 403],
    ['recusa-id-inexistente', 404],
    ['recusa-cota', 403],
    ['recusa-chave-errada', 401],
    ['recusa-codigo', 400],
    ['recusa-segredo', 401],
    ['recusa-renovacao', 400],
  ])
  for (const name of CARD_CASES) assert.equal(status[name], refused.get(name) ?? 200, name)
  assert.equal(done.asked.length, 2, 'two logins')
})

test('as medidas dizem sim ou não, e a rajada acha a cota com o Retry after no corpo', async () => {
  const done = await run()
  assert.deepEqual(done.findings, {
    renewalEndsPreviousKey: false,
    newRefreshKeySent: false,
    quotaRefusalObtained: true,
    quotaBodyHasRetryAfter: true,
    concurrencyRefusalSeen: false,
    burstStoppedByOtherAnswer: false,
    mailboxMessages: 4,
    missing: [],
  })
  const quota = rawsOf(done.out).find((raw) => raw.case === 'recusa-cota')
  assert.ok(JSON.stringify(quota?.body).includes('Retry after'))
  const bare = await run({ noQuota: true })
  assert.equal(bare.findings.quotaRefusalObtained, false)
  assert.equal(
    rawsOf(bare.out).some((raw) => raw.case === 'recusa-cota'),
    false,
  )
  const other = await run({ quotaWithoutRetryAfter: true })
  assert.equal(other.findings.quotaBodyHasRetryAfter, false)
  assert.equal((await run({ renewalEndsKeys: true })).findings.renewalEndsPreviousKey, true)
})

test('uma recusa de chamadas paralelas fica à parte, e só a de cota (403) vira recusa-cota', async () => {
  const done = await run({ concurrencyLimit: 5 })
  const raws = rawsOf(done.out)
  const cota = raws.find((raw) => raw.case === 'recusa-cota')
  const parallel = raws.find((raw) => raw.case === 'medida-concorrencia')
  assert.equal(cota?.status, 403)
  assert.ok(JSON.stringify(cota?.body).includes('Retry after'))
  assert.equal(parallel?.status, 429)
  assert.ok(JSON.stringify(parallel?.body).includes('concurrent'))
  assert.equal(done.findings.concurrencyRefusalSeen, true)
  assert.equal(done.findings.quotaBodyHasRetryAfter, true)
  assert.ok(done.waited.length > 0, 'the burst slows down')
})

test('qualquer outra resposta da rajada fica como medida-recusa-rajada e a rajada para', async () => {
  for (const status of [500, 429]) {
    const done = await run({ strangeAnswerStatus: status })
    const raws = rawsOf(done.out)
    assert.equal(raws.find((raw) => raw.case === 'medida-recusa-rajada')?.status, status)
    assert.equal(
      raws.some((raw) => raw.case === 'recusa-cota'),
      false,
      'no quota refusal',
    )
    assert.equal(done.findings.burstStoppedByOtherAnswer, true)
    assert.equal(done.findings.quotaRefusalObtained, false)
    const reads = done.world.seen.filter((request) =>
      new URL(request.url).pathname.includes('/messages/'),
    ).length
    assert.ok(reads < 60, `the burst stopped early (${reads} reads)`)
  }
})

test('uma segunda renovação recusada não conta como a chave anterior que acabou', async () => {
  const done = await run({ secondRenewalRefused: true })
  assert.equal(rawsOf(done.out).find((raw) => raw.case === 'renovacao-2')?.status, 400)
  assert.equal(done.findings.renewalEndsPreviousKey, false)
  assert.deepEqual(
    done.said.filter((line) => line.includes('K1 after')),
    ['  K1 after renovacao: status 200', '  K1 after renovacao-2: status 200'],
  )
})

test('a janela de mensagens-janela é de 30 dias e o before vai um segundo além do fim', async () => {
  const done = await run()
  const raw = rawsOf(done.out).find((one) => one.case === 'mensagens-janela')
  const now = Date.parse('2026-12-12T12:00:00.000Z') / 1000
  assert.equal(raw?.query.q, `after:${now - 30 * 86_400} before:${now + 1}`)
})

test('a chave anterior é lida depois de cada uma das duas renovações', async () => {
  const done = await run()
  assert.deepEqual(
    done.said.filter((line) => line.includes('K1 after')),
    ['  K1 after renovacao: status 200', '  K1 after renovacao-2: status 200'],
  )
  assert.deepEqual(done.waited, [], 'nothing to wait for in the session')
})

test('a chave de renovação do passo seguinte fica só num arquivo do bruto, só do dono', async () => {
  const done = await run()
  const state = join(done.out, 'pagetoken.state.json')
  assert.equal(statSync(state).mode & 0o777, 0o600)
  assert.ok(readFileSync(state, 'utf8').includes('refresh-invented'))
})

test('o passo seguinte lê o pageToken guardado 2 e 24 horas depois, e diz sim ou não', async () => {
  const done = await run({ pageTokenDiesAtTheThirdUse: true })
  const state = join(done.out, 'pagetoken.state.json')
  assert.equal(await followUp(done, '2h'), true)
  assert.equal(existsSync(state), true, 'the 24 hours step still needs the key')
  assert.equal(await followUp(done, '24h'), false)
  assert.equal(existsSync(state), false, 'the renewal key goes after the last step')
  const file = JSON.parse(readFileSync(join(done.out, 'pagetoken.follow-up.json'), 'utf8'))
  assert.deepEqual(file, { '2h': true, '24h': false })
  assert.equal(
    done.said.some((line) => line.includes('pageToken after 24h: no')),
    true,
  )
})

test('a sessão não pede nenhuma ação de apagar nem lê história, conversa ou bytes de anexo', async () => {
  const done = await run()
  assert.equal(
    done.said.some((line) => /delete|apag/i.test(line)),
    false,
  )
  const paths = done.world.seen.map((request) => new URL(request.url).pathname)
  for (const gone of ['/history', '/threads/', '/attachments/'])
    assert.equal(
      paths.some((path) => path.includes(gone)),
      false,
      gone,
    )
})

test('o login sem a caixa de ler vem antes, e o segundo pede só ler', async () => {
  const done = await run()
  assert.deepEqual(
    done.asked.map((url) => url.searchParams.get('scope')),
    ['openid email', 'openid email https://www.googleapis.com/auth/gmail.readonly'],
  )
})

test('sem a caixa de ler marcada a sessão para, e sem um tipo de e-mail ela diz qual falta', async () => {
  await assert.rejects(run({ mailBoxUnticked: true }), /mail box/)
  assert.deepEqual((await run({ noFileMail: true })).findings.missing, ['mensagem-anexo'])
})

test('o pulo de medida-* vale: um bruto de medida com dado real não vira gravação', () => {
  const out = mkdtempSync(join(tmpdir(), 'gmail-medida-'))
  try {
    function raw(name: string, body: unknown) {
      return {
        case: name,
        method: 'GET',
        path: '/x',
        query: {},
        status: 200,
        body,
        recordedAt: '2026-12-12',
      }
    }
    writeFileSync(join(out, 'medida-x.raw.json'), JSON.stringify(raw('medida-x', { a: 'real' })))
    writeFileSync(join(out, 'conta.raw.json'), JSON.stringify(raw('conta', { a: 'real' })))
    writeFileSync(join(out, 'pagetoken.state.json'), '{"refresh":"x"}')
    assert.deepEqual(
      rawsIn(out).map((one) => one.case),
      ['conta'],
    )
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})

test('nenhuma chave vai para um arquivo nem para o terminal, e o bearer não vai à origem do token', async () => {
  const done = await run()
  const everything = `${done.text}\n${done.said.join('\n')}`
  for (const secret of [
    APP.clientSecret,
    'access-invented',
    'refresh-invented',
    'code-invented',
    'signature-invented',
  ])
    assert.equal(everything.includes(secret), false, secret)
  for (const real of ['Ana Silva', 'ana.silva@', 'Proposta secreta', '998877665544332211009'])
    assert.equal(done.said.join('\n').includes(real), false, real)
  for (const request of done.world.seen) {
    const { origin } = new URL(request.url)
    if (origin === 'https://oauth2.googleapis.com')
      assert.equal(request.headers.get('authorization'), null)
    else assert.equal(origin, 'https://www.googleapis.com')
  }
})

test('a troca das gravações da sessão não deixa nome, assunto, anexo, documento nem telefone reais', async () => {
  const done = await run()
  const recordings = swappedGmailSession(
    rawsOf(done.out).filter((raw) => !raw.case.startsWith('medida-')),
    GMAIL,
  )
  const everything = JSON.stringify(recordings)
  for (const real of [
    'Ana',
    'Silva',
    'empresa-real',
    'Proposta secreta',
    'Boleto',
    'Clientes',
    'Nota',
    'real-message',
    'real-attachment',
    '123.456.789-00',
    '98765-4321',
    '203.0.113.7',
    '123456789012',
    '998877665544332211009',
  ])
    assert.equal(everything.includes(real), false, real)
  assert.ok(everything.includes('insufficientPermissions') || everything.includes('invalid_grant'))
})

test('o gravador do cartão recusa uma pasta dentro do repositório e não grava quando algo sobra', () => {
  const script = join(import.meta.dirname, 'record-connector.ts')
  const recordings = join(import.meta.dirname, '..', 'packages/connectors/src/gmail/recordings')
  const inside = spawnSync(process.execPath, [
    script,
    '--connector',
    'gmail',
    '--out',
    import.meta.dirname,
    '--swap',
  ])
  assert.notEqual(inside.status, 0)
  const out = mkdtempSync(join(tmpdir(), 'gmail-cli-'))
  try {
    const raw = {
      case: 'recusa-sem-ler',
      method: 'GET',
      path: '/gmail/v1/users/me/messages',
      query: {},
      status: 403,
      body: { error: { message: 'ask alguem@empresa-real.test' } },
      recordedAt: '2026-12-12',
    }
    writeFileSync(join(out, 'recusa-sem-ler.raw.json'), JSON.stringify(raw))
    const swapped = spawnSync(process.execPath, [
      script,
      '--connector',
      'gmail',
      '--out',
      out,
      '--swap',
    ])
    assert.notEqual(swapped.status, 0)
    assert.match(swapped.stderr.toString(), /nothing is saved/i)
    assert.equal(existsSync(join(recordings, 'recusa-sem-ler.json')), false)
  } finally {
    rmSync(out, { recursive: true, force: true })
    rmSync(join(recordings, 'recusa-sem-ler.json'), { force: true })
  }
})
