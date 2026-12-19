// One test per hostile value the review found alive after the swap (invented name "Zuleica Bragantino").
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { GOOGLE_BODIES } from './record-gmail-bodies.ts'
import { assertNothingLeft, openedViews } from './record-gmail-leaks.ts'
import { assertKnownRefusal } from './record-gmail-refusals.ts'
import { swappedGmailSession } from './record-gmail-swap.ts'
import { refusalText } from './record-google-swap-kit.ts'

const GMAIL = { id: 'gmail', name: 'Gmail' }
const REAL = ['zuleica', 'bragantino', '12345678900', '98765']

function b64url(text: string | Uint8Array) {
  return Buffer.from(text).toString('base64url')
}

function file(name: string, body: unknown, status = 200, path = '/gmail/v1/users/me/messages') {
  return { case: name, method: 'GET', path, query: {}, status, body, recordedAt: '2026-12-12' }
}

function swap(body: unknown) {
  return swappedGmailSession([file('x', body)], GMAIL)[0]?.body
}

function leaked(body: unknown) {
  const opened = openedViews(JSON.stringify(body)).join('\n').toLowerCase()
  return REAL.filter((one) => opened.includes(one))
}

function headers(...pairs: [string, string][]) {
  return { payload: { headers: pairs.map(([name, value]) => ({ name, value })) } }
}

function raw(...lines: string[]) {
  return { raw: b64url([...lines, '', 'corpo'].join('\r\n')) }
}

test('o boundary é inventado, no cabeçalho e dentro de raw', () => {
  const value = 'multipart/mixed; boundary="Zuleica_Bragantino_123456789"'
  assert.deepEqual(leaked(swap(headers(['Content-Type', value]))), [])
  assert.deepEqual(leaked(swap(raw(`Content-Type: ${value}`))), [])
})

test('um charset que não é de uma lista conhecida sai, e um conhecido fica pelo nome canônico', () => {
  assert.deepEqual(
    leaked(swap(headers(['Content-Type', 'text/plain; charset="Zuleica-Bragantino"']))),
    [],
  )
  const kept = swap(headers(['Content-Type', 'text/plain; charset=ISO-8859-1']))
  assert.ok(JSON.stringify(kept).includes('text/plain; charset=\\"windows-1252\\"'))
})

test('um nome de parâmetro estranho sai, e um `;` entre aspas não parte o parâmetro', () => {
  assert.deepEqual(
    leaked(swap(headers(['Content-Type', 'text/plain; zuleicabragantino12345678900=1']))),
    [],
  )
  assert.deepEqual(
    leaked(swap(headers(['Content-Type', 'text/plain; name="a;charset=Zuleica.pdf"']))),
    [],
  )
  assert.deepEqual(
    leaked(swap(headers(['Content-Type', 'text/plain; name="x"; boundary=Zuleica Bragantino']))),
    [],
  )
  // The `;` is inside the quotes: the extension of the whole name is still read.
  assert.match(
    JSON.stringify(swap(headers(['Content-Type', 'application/pdf; name="a;b.pdf"']))),
    /name=\\"arquivo\d+\.pdf\\"/,
  )
})

test('um tipo fora da lista vira o tipo que não diz nada, no mimeType e no Content-Type', () => {
  const type = 'application/vnd.bragantino-contrato-zuleica'
  assert.deepEqual(leaked(swap({ mimeType: type, ...headers(['Content-Type', type]) })), [])
  assert.ok(JSON.stringify(swap({ mimeType: type })).includes('application/octet-stream'))
  assert.equal(JSON.stringify(swap({ mimeType: 'text/html' })), '{"mimeType":"text/html"}')
})

test('o comentário do Date sai, no cabeçalho e dentro de raw, e a data fica', () => {
  const date = 'Mon, 7 Dec 2026 10:00:00 -0300'
  assert.deepEqual(leaked(swap(headers(['Date', `${date} (Zuleica)`]))), [])
  assert.deepEqual(leaked(swap(raw(`Date: ${date} (Zuleica Bragantino)`))), [])
  assert.ok(JSON.stringify(swap(headers(['Date', `${date} (BRT)`]))).includes(`"value":"${date}"`))
})

test('a extensão do nome do arquivo só fica se for de uma lista curta', () => {
  const names = ['Contrato.Zulei', 'cpf.98765', 'Zuleica.pdf']
  const out = JSON.stringify(swap({ parts: names.map((filename) => ({ filename })) }))
  assert.deepEqual(leaked(out), [])
  assert.match(out, /arquivo\d+\.pdf/)
  assert.doesNotMatch(out, /arquivo\d+\.(Zulei|98765)/i)
})

test('um rótulo, um scope e um mimeType com palavras não ficam', () => {
  assert.deepEqual(leaked(swap({ labelIds: ['INBOX', 'CATEGORY_ZULEICA'] })), [])
  assert.deepEqual(leaked(swap({ scope: 'openid Zuleica Bragantino' })), [])
  assert.deepEqual(leaked(swap({ labels: [{ id: 'Label_Zuleica', name: 'Bragantino' }] })), [])
  assert.deepEqual(
    JSON.parse(JSON.stringify(swap({ labelIds: ['INBOX'], scope: 'openid email' }))),
    { labelIds: ['INBOX'], scope: 'openid email' },
  )
})

test('uma recusa só diz palavras do Google: nome e telefone saem ou recusam', () => {
  function refuse(message: string) {
    return swappedGmailSession([file('r', { error: { message } }, 403)], GMAIL)
  }
  assert.throws(() => refuse('Zuleica Bragantino not found'), /nothing is saved/i)
  assert.throws(() => refuse('contrato_zuleica'), /nothing is saved/i)
  const phone = refuse('Request had insufficient scopes for 11 98765 4321').at(0)
  assert.equal(JSON.stringify(phone?.body).includes('98765'), false)
  const quota = refuse('User-rate limit exceeded. Retry after 2026-12-12T10:00:00.000Z').at(0)
  assert.ok(JSON.stringify(quota?.body).includes('Retry after 2026-12-12T10:00:00.000Z'))
})

test('um segmento do caminho que não é da sessão sai trocado', () => {
  const [one] = swappedGmailSession(
    [file('x', {}, 200, '/gmail/v1/users/me/labels/Label_Zuleica_Bragantino')],
    GMAIL,
  )
  assert.deepEqual(leaked(one?.route), [])
  assert.match(one?.route.path ?? '', /^\/gmail\/v1\/users\/me\/labels\/segmento\d+$/)
})

test('a verificação lê um corpo base64 padrão que só se abre inteiro, e um nome em ISO-8859-1', () => {
  const name = 'Zuleica Bragantino'
  // Standard base64 with a `+` or `/` in every piece, so that no piece alone says the name.
  let hidden = ''
  const alphabet = ['a', '/', 'ã', '>', '?', 'õ']
  const prefixes = alphabet.flatMap((one) =>
    alphabet.flatMap((two) => alphabet.map((three) => `${one}${two}${three}`)),
  )
  for (const prefix of prefixes) {
    const encoded = Buffer.from(`${prefix} ${name}`).toString('base64')
    const pieces = encoded
      .split(/[+/]/)
      .map((piece) => Buffer.from(piece, 'base64').toString('latin1'))
    const alone = pieces.some((piece) => /zuleica|bragantino/i.test(piece))
    if (/[+/]/.test(encoded) && !alone && hidden === '') hidden = encoded
  }
  assert.notEqual(hidden, '', 'a payload that needs the whole run')
  assert.throws(
    () => assertNothingLeft({ x: 'Zuleica' }, new Set([hidden]), new Set()),
    /nothing is saved/,
  )
  // `í` is one byte in ISO-8859-1 and breaks the word when read as UTF-8.
  const word = `=?ISO-8859-1?B?${Buffer.from('Bragant\xedno Zuleica', 'latin1').toString('base64')}?=`
  assert.throws(
    () => assertNothingLeft({ x: 'Bragantíno' }, new Set([word]), new Set()),
    /nothing is saved/,
  )
  assert.throws(
    () => assertNothingLeft({ x: 'Zuleica' }, new Set([word]), new Set()),
    /nothing is saved/,
  )
})

test('um corpo latin1 que sobra é achado, e um texto que a troca escreveu não é vazamento', () => {
  const latin1 = b64url(Buffer.from('Contrato de José Bragantíno', 'latin1'))
  assert.throws(
    () => assertNothingLeft({ x: 'Bragantíno' }, new Set([latin1]), new Set()),
    /nothing is saved/,
  )
  assert.doesNotThrow(() =>
    assertNothingLeft(
      { x: 'Texto inventado 1' },
      new Set([b64url('Texto de Zuleica Bragantino')]),
      new Set(['Texto inventado 1']),
    ),
  )
})

test('um original que a troca guardou por engano seria pego: só o que ela escreveu é isento', () => {
  const originals = new Set(['Zuleica Bragantino'])
  assert.throws(() => assertNothingLeft({ x: 'Zuleica' }, originals, new Set()), /nothing is saved/)
  assert.doesNotThrow(() => assertNothingLeft({ x: 'Zuleica' }, originals, new Set(['Zuleica'])))
})

test('palavras iguais às que a troca guarda (plain, utf, INBOX) no corpo não travam a gravação', () => {
  const body = b64url('plain html utf INBOX Bearer charset windows')
  const swapped = swap({
    mimeType: 'text/plain',
    labelIds: ['INBOX'],
    ...headers(['Content-Type', 'text/plain; charset=utf-8']),
    payload: { body: { data: body } },
  })
  assert.ok(JSON.stringify(swapped).includes('text/plain'))
})

test('um nome curto em uma palavra RFC 2047 só se lê pelo charset da palavra', () => {
  // Too short for a base64 run to open it: only the word's own charset says `João`.
  const b = '=?ISO-8859-1?B?Sm/jbw==?='
  const q = '=?ISO-8859-1?Q?Jo=E3o?='
  assert.equal(openedViews(b).includes('João'), true)
  assert.equal(openedViews(q).includes('João'), true)
  for (const word of [b, q])
    assert.throws(
      () => assertNothingLeft({ x: 'João' }, new Set([word]), new Set()),
      /nothing is saved/,
    )
})

test('format, partId e internalDate só ficam com a forma fechada', () => {
  assert.deepEqual(leaked(swap(headers(['Content-Type', 'text/plain; format=Zuleica']))), [])
  assert.ok(
    JSON.stringify(
      swap(headers(['Content-Type', 'text/plain; format=flowed; delsp=yes'])),
    ).includes('format=flowed; delsp=yes'),
  )
  assert.deepEqual(leaked(swap({ partId: 'Zuleica' })), [])
  assert.deepEqual(leaked(swap({ internalDate: '12345678900x' })), [])
  assert.deepEqual(
    JSON.parse(JSON.stringify(swap({ partId: '0.1', internalDate: '1796000000000' }))),
    {
      partId: '0.1',
      internalDate: '1796000000000',
    },
  )
})

test('os dez cabeçalhos do cartão ficam, com Bcc, Reply-To, Message-ID e In-Reply-To trocados', () => {
  const kept: [string, string][] = [
    ['From', 'Ana Zuleica <ana@exemplo.org>'],
    ['To', 'Bragantino <b@exemplo.org>'],
    ['Cc', 'c@exemplo.org'],
    ['Bcc', 'Zuleica <d@exemplo.org>'],
    ['Reply-To', 'Zuleica <r@exemplo.org>'],
    ['Subject', 'Contrato Bragantino'],
    ['Date', 'Mon, 7 Dec 2026 10:00:00 -0300'],
    ['Message-ID', '<zuleica.bragantino@exemplo.org>'],
    ['In-Reply-To', '<bragantino.zuleica@exemplo.org>'],
    ['Content-Type', 'text/plain; charset=utf-8'],
  ]
  const out = swap(
    headers(...kept, ['Received', 'from zuleica ([203.0.113.7])'], ['X-Owner', 'Zuleica']),
  )
  assert.deepEqual(leaked(out), [])
  const names = JSON.stringify(out)
    .match(/"name":"([^"]+)"/g)
    ?.map((one) => one.slice(8, -1))
  assert.deepEqual(
    names,
    kept.map(([name]) => name),
  )
  assert.match(JSON.stringify(out), /"Message-ID","value":"<conta\d+@example\.com>"/)
})

test('os envelopes reais do Google que o repositório guarda passam pelo vocabulário das recusas', () => {
  const folder = join(import.meta.dirname, '..', 'packages/connectors/src/google-agenda/recordings')
  const files = readdirSync(folder).filter((name) => name.startsWith('recusa-'))
  assert.ok(files.length >= 6, 'the stored refusals')
  for (const name of files) {
    const { body } = JSON.parse(readFileSync(join(folder, name), 'utf8'))
    assert.doesNotThrow(() => assertKnownRefusal(refusalText(body)), name)
  }
  for (const body of GOOGLE_BODIES) assert.doesNotThrow(() => assertKnownRefusal(refusalText(body)))
})

test('um número em grupos numa recusa é mascarado, e a data do Retry after fica', () => {
  const body = refusalText({
    error: {
      message:
        'for 9876 54321 and 11 98765 4321 and 123.456.789-00, Retry after 2026-12-12T10:00:00.000Z',
    },
  })
  assert.equal(
    JSON.stringify(body),
    '{"error":{"message":"for 000000 and 000000 and 000000, Retry after 2026-12-12T10:00:00.000Z"}}',
  )
})

test('palavras do caminho e REDACTED num e-mail real não travam a gravação', () => {
  const swapped = swappedGmailSession(
    [
      file('a', { snippet: 'messages users labels profile gmail REDACTED' }, 200),
      file('troca', { access_token: 'REDACTED', token_type: 'Bearer' }, 200),
    ],
    GMAIL,
  )
  assert.equal(swapped.length, 2)
})

test('um rótulo de usuário mantém a forma Label_<n>, e o do sistema fica', () => {
  const out = JSON.stringify(
    swap({ labelIds: ['INBOX', 'Label_77'], labels: [{ id: 'Label_88', name: 'Zuleica' }] }),
  )
  assert.match(out, /"labelIds":\["INBOX","Label_\d+"\]/)
  assert.doesNotMatch(out, /Label_77|Label_88|Zuleica/)
  assert.match(out, /"id":"Label_\d+"/)
})

test('a body that says "charset" does not stop the swap, and the kept Content-Type still has it', () => {
  const html = b64url('<meta charset="utf-8"> Zuleica Bragantino')
  const out = swappedGmailSession(
    [
      file('x', {
        payload: {
          headers: [{ name: 'Content-Type', value: 'text/html; charset="utf-8"' }],
          body: { data: html },
        },
      }),
    ],
    GMAIL,
  )[0]?.body
  assert.ok(JSON.stringify(out).includes('charset='))
  assert.deepEqual(leaked(out), [])
})

test('a refusal with Google quota wording passes the vocabulary; a name does not', () => {
  const body = {
    error: {
      code: 403,
      message: 'Quota exceeded for metric total cost units per minute caribou proto messages',
    },
  }
  assert.doesNotThrow(() => assertKnownRefusal(refusalText(body)))
  const named = { error: { code: 403, message: 'Quota exceeded Zuleica' } }
  assert.throws(() => assertKnownRefusal(refusalText(named)))
})

test('a part with no file name keeps none, and an attachment name is invented', () => {
  const out = swap({
    payload: {
      filename: '',
      parts: [
        { partId: '1', filename: 'Boleto Zuleica.pdf', body: { attachmentId: 'x1', size: 9 } },
      ],
    },
  }) as { payload: { filename: string; parts: { filename: string }[] } }
  assert.equal(out.payload.filename, '')
  assert.match(out.payload.parts[0]?.filename ?? '', /^arquivo\d+\.pdf$/)
})
