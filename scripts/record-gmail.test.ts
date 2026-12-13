import assert from 'node:assert/strict'
import { test } from 'node:test'
import { z } from 'zod'
import { assertNothingLeft, openedViews, swappedGmailSession } from './record-gmail-swap.ts'

const GMAIL = { id: 'gmail', name: 'Gmail' }

function b64url(text: string | Uint8Array) {
  return Buffer.from(text).toString('base64url')
}

function unb64url(text: string) {
  return Buffer.from(text, 'base64url').toString('utf8')
}

function file(name: string, body: unknown, status = 200) {
  return {
    case: name,
    method: 'GET',
    path: '/gmail/v1/users/me/messages',
    query: { q: 'a' },
    status,
    body,
    recordedAt: '2026-12-12',
  }
}

function swap(body: unknown) {
  const [one] = swappedGmailSession([file('x', body)], GMAIL)
  return one?.body
}

/** The mail of the reviewer's list, with invented values only. */
function message(overrides: Record<string, unknown> = {}) {
  return {
    id: 'realmsg1',
    threadId: 'realthr1',
    historyId: '7654321',
    snippet: 'Proposta Acme para Ana Silva',
    internalDate: '1796000000000',
    labelIds: ['INBOX', 'Label_77'],
    payload: {
      mimeType: 'multipart/mixed',
      headers: [
        { name: 'From', value: 'Davi Fundador <Davi@Empresa.com.br>' },
        { name: 'To', value: 'bia@example.org' },
        { name: 'Cc', value: 'Carla Souza <carla@example.net>, dani@example.net' },
        { name: 'Subject', value: 'Boleto de dezembro' },
        { name: 'Date', value: 'Mon, 7 Dec 2026 10:00:00 -0300' },
        { name: 'Content-Type', value: 'multipart/mixed; boundary="fronteira"' },
        { name: 'Message-ID', value: '<abc@mail.example.com>' },
        { name: 'Received', value: 'from mx.example.com ([203.0.113.7])' },
        { name: 'X-Mailer', value: 'Programa Inventado' },
      ],
      parts: [
        {
          partId: '0',
          mimeType: 'text/plain',
          filename: '',
          headers: [
            { name: 'Content-Type', value: 'text/plain; charset="UTF-8"' },
            { name: 'Content-Disposition', value: 'inline; filename="Nota Ana Silva.txt"' },
          ],
          body: {
            size: 80,
            data: b64url('Proposta Acme para Ana Silva, CPF 123.456.789-00, tel (11) 98765-4321'),
          },
        },
        {
          partId: '1',
          mimeType: 'application/pdf',
          filename: 'Boleto Ana Silva.pdf',
          headers: [
            {
              name: 'Content-Type',
              value: 'application/pdf; name="Boleto Ana Silva.pdf"; charset=utf-8',
            },
          ],
          body: { size: 12, attachmentId: 'realatt1' },
        },
      ],
    },
    ...overrides,
  }
}

const Headers = z.object({
  payload: z.object({
    headers: z.array(z.object({ name: z.string(), value: z.string() })),
    parts: z.array(
      z.object({
        filename: z.string(),
        headers: z.array(z.object({ name: z.string(), value: z.string() })),
        body: z.object({ data: z.string().optional() }),
      }),
    ),
  }),
})

function leaks(body: unknown, real: string[]) {
  const text = JSON.stringify(body)
  const opened = openedViews(text).join('\n')
  return real.filter((one) => opened.toLowerCase().includes(one.toLowerCase()))
}

test('cabeçalhos: nome, assunto, endereço e parâmetros do Content-Type saem trocados', () => {
  const swapped = swap(message())
  assert.deepEqual(
    leaks(swapped, ['Davi', 'Fundador', 'empresa', 'Boleto', 'Ana Silva', 'Carla']),
    [],
  )
  const { headers } = Headers.parse(swapped).payload
  assert.deepEqual(
    headers.map((one) => one.name),
    ['From', 'To', 'Cc', 'Subject', 'Date', 'Content-Type'],
  )
  function value(name: string) {
    return headers.find((one) => one.name === name)?.value
  }
  assert.match(value('From') ?? '', /^conta\d+@example\.com$/)
  assert.match(value('Cc') ?? '', /^conta\d+@example\.com, conta\d+@example\.com$/)
  assert.match(value('Subject') ?? '', /^Assunto inventado \d+$/)
  assert.equal(value('Date'), 'Mon, 7 Dec 2026 10:00:00 -0300')
  assert.equal(value('Content-Type'), 'multipart/mixed; boundary="fronteira"')
})

test('o name do Content-Type e o filename da parte viram inventados, e a extensão fica', () => {
  const parts = Headers.parse(swap(message())).payload.parts
  const name = /name="(arquivo\d+\.pdf)"/.exec(parts[1]?.headers[0]?.value ?? '')?.[1]
  assert.match(
    parts[1]?.headers[0]?.value ?? '',
    /^application\/pdf; name="arquivo\d+\.pdf"; charset="utf-8"$/,
  )
  assert.equal(parts[1]?.filename, name, 'one real name, one invented name')
})

test('nome, CPF e telefone no corpo, e o trecho, não sobram', () => {
  const swapped = swap(message())
  assert.deepEqual(
    leaks(swapped, ['Proposta', 'Acme', 'Ana', 'Silva', '123.456.789-00', '98765-4321', 'CPF']),
    [],
  )
  const data = Headers.parse(swapped).payload.parts[0]?.body.data ?? ''
  assert.match(unb64url(data), /^Texto inventado \d+ ção$/)
  assert.match(JSON.stringify(swapped), /"snippet":"Texto inventado \d+"/)
})

test('o domínio hd e o nome do userinfo não sobram', () => {
  const swapped = swap({
    sub: '998877665544332211009',
    email: 'Davi@Empresa.com.br',
    name: 'Davi Fundador',
    given_name: 'Davi',
    hd: 'empresa.com.br',
    email_verified: true,
  })
  assert.deepEqual(leaks(swapped, ['Davi', 'Fundador', 'empresa', '998877665544332211009']), [])
})

test('uma mensagem inteira em raw perde Subject, nome, Received e IP', () => {
  const raw = b64url(
    [
      'Received: from a (b [198.51.100.9])',
      ' by c',
      'Message-ID: <1@x.test>',
      'From: Ana Silva <ana@example.com>',
      'Subject: Demissao de Ana Silva',
      'Content-Type: text/plain; name="Boleto Ana Silva.pdf"',
      '',
      'corpo com Ana Silva e 11987654321',
    ].join('\r\n'),
  )
  const swapped = swap({ raw })
  assert.deepEqual(
    leaks(swapped, ['Ana', 'Silva', 'Demissao', '198.51.100.9', 'x.test', '11987654321']),
    [],
  )
  const opened = unb64url(z.object({ raw: z.string() }).parse(swapped).raw)
  assert.match(opened, /^From: conta\d+@example\.com\r\nSubject: Assunto inventado \d+\r\n/)
  assert.doesNotMatch(opened, /Received|Message-ID/)
})

test('endereço em base64 padrão dentro de raw e nome em RFC 2047 não sobram', () => {
  // Bytes that give `+` and `/` in standard base64, which base64url writes as `-` and `_`.
  const hidden = Buffer.from('ana@example.com ?>?>?>')
  assert.match(hidden.toString('base64'), /[+/]/)
  const raw = b64url(
    [
      'From: =?UTF-8?B?QW5hIFNpbHZh?= <ana@example.com>',
      'To: =?ISO-8859-1?Q?Jos=E9_Moura?= <jose@example.org>',
      'Content-Transfer-Encoding: base64',
      '',
      hidden.toString('base64'),
    ].join('\r\n'),
  )
  const swapped = swap({
    raw,
    payload: { headers: [{ name: 'From', value: '=?UTF-8?B?QW5hIFNpbHZh?=' }] },
  })
  assert.deepEqual(leaks(swapped, ['Ana', 'Silva', 'José', 'Moura', 'ana@', 'jose@']), [])
})

test('um corpo que não é UTF-8 se grava, e continua sem ser UTF-8', () => {
  const latin1 = Buffer.from('Proposta Acme para José Moura, ação', 'latin1')
  const [one] = swappedGmailSession(
    [
      file('email-charset', {
        payload: { mimeType: 'text/plain', body: { data: b64url(latin1) } },
      }),
    ],
    GMAIL,
  )
  const data = z
    .object({ payload: z.object({ body: z.object({ data: z.string() }) }) })
    .parse(one?.body).payload.body.data
  const bytes = Buffer.from(data, 'base64url')
  assert.equal(bytes.includes(0xe9), true)
  assert.equal(
    new TextDecoder('utf-8', { fatal: true }).decode.bind(null, bytes) !== undefined,
    true,
  )
  assert.throws(() => new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  assert.equal(new TextDecoder('iso-8859-1').decode(bytes).includes('Moura'), false)
  assert.equal(one?.replaced.includes('payload.body.data'), true)
})

test('o mesmo valor real vira o mesmo inventado em todos os arquivos, sem diferença de caixa', () => {
  const [list, one, own] = swappedGmailSession(
    [
      file('emails-1', { messages: [{ id: 'realmsg1', threadId: 'realthr1' }] }),
      file('email-texto', message()),
      file('conta', { sub: '1', email: 'DAVI@empresa.com.br' }),
    ],
    GMAIL,
  )
  const listed = z.object({ messages: z.array(z.object({ id: z.string() })) }).parse(list?.body)
  assert.equal(z.object({ id: z.string() }).parse(one?.body).id, listed.messages[0]?.id)
  assert.notEqual(listed.messages[0]?.id, 'realmsg1')
  const from = Headers.parse(one?.body).payload.headers[0]?.value
  const account = z.object({ email: z.string() }).parse(own?.body).email
  assert.match(from ?? '', /^conta\d+@example\.com$/)
  assert.equal(from, account, 'Davi@Empresa and DAVI@empresa are one address')
})

test('a lista replaced diz o caminho de cada texto trocado', () => {
  const [one] = swappedGmailSession([file('x', message())], GMAIL)
  for (const path of [
    'snippet',
    'id',
    'payload.parts.body.data',
    'payload.parts.filename',
    'payload.headers.value',
  ])
    assert.ok(one?.replaced.includes(path), path)
  assert.equal(one?.replaced.includes('internalDate'), false, 'a known date is kept')
})

test('uma recusa do Google fica palavra por palavra, sem o número do projeto', () => {
  const [one] = swappedGmailSession(
    [
      file(
        'recusa-sem-ler',
        { error: { status: 'PERMISSION_DENIED', message: 'project 123456 lacks scope' } },
        403,
      ),
    ],
    GMAIL,
  )
  assert.deepEqual(one?.body, {
    error: { status: 'PERMISSION_DENIED', message: 'project 000000 lacks scope' },
  })
})

test('o texto de uma recusa não faz uma palavra de um e-mail parecer vazada', () => {
  const recordings = swappedGmailSession(
    [
      file(
        'recusa',
        { error: { message: 'Request had insufficient authentication scopes.' } },
        403,
      ),
      file('email', { snippet: 'insufficient funds in the authentication of the scopes' }),
    ],
    GMAIL,
  )
  assert.equal(recordings.length, 2)
})

test('o id de uma mensagem no caminho da rota sai trocado, o mesmo do corpo', () => {
  const [list, one] = swappedGmailSession(
    [
      file('emails-1', { messages: [{ id: 'realmsg1', threadId: 'realthr1' }] }),
      { ...file('email-texto', message()), path: '/gmail/v1/users/me/messages/realmsg1' },
    ],
    GMAIL,
  )
  const id = z.object({ messages: z.array(z.object({ id: z.string() })) }).parse(list?.body)
    .messages[0]?.id
  assert.equal(one?.route.path, `/gmail/v1/users/me/messages/${id}`)
  assert.throws(
    () =>
      assertNothingLeft(
        [{ path: '/messages/real-person-1' }],
        new Set(['real-person-1']),
        new Set(),
      ),
    /nothing is saved/,
  )
})

test('um Date que não é uma data, e um Content-Type sem tipo, saem inventados', () => {
  const swapped = swap({
    payload: {
      headers: [
        { name: 'Date', value: 'Davi Fundador em 7 de dezembro' },
        { name: 'Content-Type', value: 'Boleto Ana Silva' },
      ],
    },
  })
  assert.deepEqual(leaks(swapped, ['Davi', 'Fundador', 'dezembro', 'Boleto', 'Silva']), [])
})
