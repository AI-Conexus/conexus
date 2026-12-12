import assert from 'node:assert/strict'
import { test } from 'node:test'
import { z } from 'zod'
import { assertNothingLeft, swapGmail, swappedGmailSession } from './record-gmail.ts'

function b64(text: string) {
  return Buffer.from(text, 'utf8').toString('base64url')
}

function unb64(text: string) {
  return Buffer.from(text, 'base64url').toString('utf8')
}

const Headers = z.object({
  payload: z.object({ headers: z.array(z.object({ name: z.string(), value: z.string() })) }),
})
const Parts = z.object({
  payload: z.object({
    parts: z.array(z.object({ body: z.object({ data: z.string().optional() }) })),
  }),
})
const Raw = z.object({ raw: z.string() })
const Listed = z.object({ messages: z.array(z.object({ id: z.string() })) })
const Identified = z.object({ id: z.string() })
const Data = z.object({ data: z.string() })

function message(overrides: Record<string, unknown> = {}) {
  return {
    id: 'real-message-id-1',
    threadId: 'real-thread-id-1',
    snippet: 'Ola Ana, o boleto segue',
    internalDate: '1796000000000',
    payload: {
      mimeType: 'multipart/mixed',
      headers: [
        { name: 'From', value: 'Ana <ana@example.com>' },
        { name: 'To', value: 'bia@example.org' },
        { name: 'Subject', value: 'Boleto de dezembro' },
        { name: 'Date', value: 'Mon, 7 Dec 2026 10:00:00 -0300' },
        { name: 'Content-Type', value: 'multipart/mixed; boundary="x"' },
        { name: 'Message-ID', value: '<abc@mail.example.com>' },
        { name: 'Received', value: 'from mx.example.com ([203.0.113.7])' },
        { name: 'X-Mailer', value: 'invented' },
      ],
      parts: [
        {
          mimeType: 'text/plain',
          filename: '',
          body: { size: 40, data: b64('Oi, escreva para ana@example.com hoje.') },
        },
        {
          mimeType: 'application/pdf',
          filename: 'boleto-ana.pdf',
          body: { size: 12, attachmentId: 'real-attachment-id-1' },
        },
      ],
    },
    ...overrides,
  }
}

test('endereço escondido no base64url', () => {
  const swapped = swapGmail(message())
  const text = JSON.stringify(swapped)
  assert.equal(text.includes('ana@example.com'), false, 'plain')
  assert.equal(text.includes(b64('Oi, escreva para ana@example.com hoje.')), false, 'encoded')
  const part = Parts.parse(swapped).payload.parts[0]
  assert.match(unb64(part?.body.data ?? ''), /^Oi, escreva para conta\d+@example\.com hoje\.$/)

  // A body that survives the swap with an address inside it is the leak the trap must catch.
  for (const hidden of [
    { data: b64('fale com ana@example.com') },
    { raw: b64(`To: ana@example.com\r\n\r\ntexto`) },
    { data: b64(b64('ana@example.com')) },
  ])
    assert.throws(() => assertNothingLeft({ payload: { body: hidden } }), /nothing is saved/)
})

test('cabeçalhos', () => {
  const swapped = Headers.parse(swapGmail(message()))
  assert.deepEqual(
    swapped.payload.headers.map((one) => one.name),
    ['From', 'To', 'Subject', 'Date', 'Content-Type'],
  )
  const text = JSON.stringify(swapped)
  const values = swapped.payload.headers.map((one) => one.value)
  for (const real of [
    'Boleto de dezembro',
    'abc@mail',
    '203.0.113.7',
    'mx.example.com',
    'real-message-id-1',
  ])
    assert.equal(text.includes(real), false, real)
  assert.ok(text.includes('Mon, 7 Dec 2026 10:00:00 -0300'), 'the date stays')
  assert.ok(values.includes('multipart/mixed; boundary="x"'), 'the content type stays')
  assert.throws(
    () => assertNothingLeft({ payload: { headers: [{ name: 'Received', value: 'invented' }] } }),
    /outside the list/,
  )
})

test('uma mensagem inteira em raw perde Received, Message-ID e IP', () => {
  const raw = b64(
    'Received: from a (b [198.51.100.9])\r\n by c\r\nMessage-ID: <1@x.test>\r\nFrom: ana@example.com\r\n\r\ncorpo',
  )
  const opened = unb64(Raw.parse(swapGmail({ raw })).raw)
  assert.match(opened, /^From: conta\d+@example\.com\r\n\r\ncorpo$/)
  assert.throws(() => assertNothingLeft({ raw }), /nothing is saved/)
})

test('o mesmo valor real vira o mesmo inventado em todos os arquivos, e o anexo de bytes mantém o tamanho', () => {
  const bytes = Buffer.from([0x25, 0x50, 0xff, 0xfe, 0x00, 0x80, 0x81, 0x90])
  function file(name: string, body: unknown) {
    return {
      case: name,
      method: 'GET',
      path: '/x',
      query: { q: 'a' },
      status: 200,
      body,
      recordedAt: '2026-12-12',
    }
  }
  const [list, one, attachment] = swappedGmailSession(
    [
      file('emails-1', { messages: [{ id: 'real-message-id-1', threadId: 'real-thread-id-1' }] }),
      file('email-com-anexo', message()),
      file('anexo', { size: bytes.length, data: bytes.toString('base64url') }),
    ],
    { id: 'gmail', name: 'Gmail' },
  )
  const listed = Listed.parse(list?.body).messages[0]?.id
  assert.equal(Identified.parse(one?.body).id, listed)
  assert.notEqual(listed, 'real-message-id-1')
  const { data } = Data.parse(attachment?.body)
  assert.equal(Buffer.from(data, 'base64url').length, bytes.length)
  assert.notDeepEqual(Buffer.from(data, 'base64url'), bytes)
})

test('uma recusa do Google fica palavra por palavra, sem o número do projeto', () => {
  const [one] = swappedGmailSession(
    [
      {
        case: 'recusa-sem-ler',
        method: 'GET',
        path: '/x',
        query: {},
        status: 403,
        recordedAt: '2026-12-12',
        body: {
          error: { status: 'PERMISSION_DENIED', message: 'project 123456789012 lacks scope' },
        },
      },
    ],
    { id: 'gmail', name: 'Gmail' },
  )
  assert.deepEqual(one?.body, {
    error: { status: 'PERMISSION_DENIED', message: 'project 000000 lacks scope' },
  })
})
