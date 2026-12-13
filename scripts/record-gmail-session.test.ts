import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { APP, rawsOf, removeRawFolders, run } from './record-gmail-fake.ts'
import { swappedGmailSession } from './record-gmail-swap.ts'

after(removeRawFolders)

const GMAIL = { id: 'gmail', name: 'Gmail' }

test('a sessão guarda cada caso do cartão e mede só sim ou não', async () => {
  const done = await run()
  const status = Object.fromEntries(rawsOf(done.out).map((raw) => [raw.case, raw.status]))
  for (const name of [
    'conta',
    'troca',
    'troca-sem-ler',
    'renovacao',
    'emails-1',
    'emails-2',
    'emails-vazia',
    'email-texto',
    'email-html',
    'email-com-anexo',
    'email-anexo-inline',
    'emails-periodo',
    'email-metadata',
    'rotulos',
    'conversa',
    'historico',
    'anexo',
    'perfil',
    'historico-mudancas',
  ])
    assert.equal(status[name], 200, name)
  assert.equal(status['historico-expirado'], 404)
  assert.equal(status['recusa-sem-ler'], 403)
  assert.equal(status['recusa-chave-errada'], 401)
  assert.equal(status['recusa-id-inexistente'], 404)
  assert.equal(status['recusa-codigo'], 400)
  assert.equal(status['recusa-segredo'], 401)
  assert.equal(status['recusa-renovacao'], 400)
  assert.deepEqual(done.findings, {
    renewalEndsPreviousKey: false,
    secondLoginEndsFirstRenewal: false,
    gmailLoginEndsAgendaKey: false,
    attachmentIdChangesBetweenReads: false,
    answersAtWwwGoogleapis: true,
    newRefreshKeySent: false,
    historyShowsLabelChange: true,
    historyShowsDelete: true,
    missing: [],
  })
  assert.deepEqual(done.waited, [10 * 60_000])
  assert.equal(done.asked.length, 3, 'three logins')
})

test('a busca por período usa segundos, e o histórico vencido é pedido', async () => {
  const done = await run()
  const urls = done.world.seen.map((request) => new URL(request.url))
  const q = urls.find(
    (url) => url.searchParams.has('q') && url.searchParams.get('q')?.includes('after:'),
  )
  assert.match(q?.searchParams.get('q') ?? '', /^after:\d{10} before:\d{10}$/)
  assert.ok(
    urls.some(
      (url) => url.pathname.endsWith('/history') && url.searchParams.get('startHistoryId') === '1',
    ),
  )
})

test('o histórico guarda a mudança de rótulo e o apagado, e um clique antes de mudar pergunta de novo', async () => {
  const early = await run({ clicksEarly: true })
  assert.equal(early.findings.historyShowsDelete, true)
  assert.equal(early.said.filter((line) => line.includes('I did it')).length, 2)
  const text = JSON.stringify(
    rawsOf(early.out).find((raw) => raw.case === 'historico-mudancas')?.body,
  )
  assert.ok(text.includes('labelsAdded') && text.includes('messagesDeleted'))
  const swapped = swappedGmailSession(
    rawsOf(early.out).filter((raw) => !raw.case.startsWith('medida-')),
    GMAIL,
  )
  const body = JSON.stringify(swapped.find((one) => one.case === 'historico-mudancas')?.body)
  assert.ok(body.includes('messagesDeleted') && body.includes('"STARRED"'))
  assert.equal(body.includes('real-message'), false)
})

test('o histórico sem apagado ou sem mudança de rótulo diz não, depois de três tentativas', async () => {
  const noDelete = await run({ noDeleteInHistory: true })
  assert.equal(noDelete.findings.historyShowsDelete, false)
  assert.equal(noDelete.findings.historyShowsLabelChange, true)
  const noLabel = await run({ noLabelChangeInHistory: true })
  assert.equal(noLabel.findings.historyShowsLabelChange, false)
  assert.equal(noLabel.findings.historyShowsDelete, true)
  assert.equal(noLabel.said.filter((line) => line.includes('I did it')).length, 3)
})

test('o primeiro login pede a agenda, o segundo só o endereço e o terceiro, ler', async () => {
  const done = await run()
  assert.deepEqual(
    done.asked.map((url) => url.searchParams.get('scope')),
    [
      'openid email https://www.googleapis.com/auth/calendar.events.readonly',
      'openid email',
      'openid email https://www.googleapis.com/auth/gmail.readonly',
    ],
  )
})

test('cada medida diz sim quando o Google faz o que ela procura', async () => {
  const ended = await run({
    renewalEndsKeys: true,
    newLoginEndsOldRenewals: true,
    gmailLoginEndsAgendaKey: true,
    attachmentIdChanges: true,
  })
  assert.equal(ended.findings.renewalEndsPreviousKey, true)
  assert.equal(ended.findings.secondLoginEndsFirstRenewal, true)
  assert.equal(ended.findings.gmailLoginEndsAgendaKey, true)
  assert.equal(ended.findings.attachmentIdChangesBetweenReads, true)
})

test('sem a caixa de ler marcada a sessão para, e sem um tipo de e-mail ela diz qual falta', async () => {
  await assert.rejects(run({ mailBoxUnticked: true }), /mail box/)
  assert.deepEqual((await run({ noFileMail: true })).findings.missing, ['email-com-anexo'])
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
