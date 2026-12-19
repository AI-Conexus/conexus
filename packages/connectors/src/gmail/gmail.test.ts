import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { requestOf, toRequest } from '@conexus/connector-sdk'
import { runConformance } from '@conexus/connector-sdk/testing'
import { gmail } from './definition.ts'
import { gmailFake } from './fake.ts'
import { mensagem } from './operations/mensagem.ts'
import { mensagens } from './operations/mensagens.ts'
import { rotulos } from './operations/rotulos.ts'
import { recording } from './recordings.ts'

runConformance(gmail, gmailFake())

type Row = Readonly<Record<string, unknown>>

function rowOf(body: unknown): Row {
  const answered = mensagem.answer({ status: 200, body })
  assert.equal(answered.kind, 'OK')
  assert.ok(answered.kind === 'OK')
  const [row] = answered.value.linhas
  assert.ok(row)
  return row
}

/** A recorded mail with its parts changed: the shape is Google's, the values are invented. */
function mail(change: (payload: Record<string, unknown>) => Record<string, unknown>) {
  const body = recording('mensagem-texto').body
  return { ...body, payload: change(structuredClone(Object(body.payload))) }
}

function b64(text: string | Uint8Array) {
  return Buffer.from(text).toString('base64url')
}

describe('o login', () => {
  it('pede só ler: openid, e-mail e gmail.readonly, com a chave de renovação e o consentimento', () => {
    assert.equal(gmail.auth.kind, 'oauth2_code')
    const params = gmail.auth.kind === 'oauth2_code' ? gmail.auth.authorize.params : {}
    assert.equal(params.scope, 'openid email https://www.googleapis.com/auth/gmail.readonly')
    assert.equal(params.access_type, 'offline')
    assert.equal(params.prompt, 'consent')
    assert.equal(gmail.auth.credentialClass, 'EXCLUSIVE')
    assert.equal(gmail.tables, undefined)
  })
})

describe('a lista de mensagens', () => {
  it('pede sem spam nem lixeira, e põe a data inicial e a final em segundos no q', () => {
    const request = requestOf(
      mensagens,
      { maxResults: 5, desde: '2026-12-01T00:00:00.900Z', ate: '2026-12-02T00:00:00Z' },
      { ref: null },
      new Date(),
    )
    const url = new URL(toRequest(gmail, request, 'k').url)
    assert.equal(url.pathname, '/gmail/v1/users/me/messages')
    assert.equal(url.searchParams.get('includeSpamTrash'), 'false')
    assert.equal(url.searchParams.get('q'), 'after:1796083200 before:1796169600')
    assert.equal(url.searchParams.get('maxResults'), '5')
  })

  it('sem datas não manda q', () => {
    const request = requestOf(mensagens, {}, { ref: null }, new Date())
    assert.equal(new URL(toRequest(gmail, request, 'k').url).searchParams.has('q'), false)
  })

  it('lê a página gravada: só id e threadId, e o cursor da seguinte', () => {
    const { body } = recording('mensagens-1')
    const answered = mensagens.answer(recording('mensagens-1'))
    assert.deepEqual(answered, {
      kind: 'OK',
      value: { linhas: body.messages, temMais: true, seguinte: body.nextPageToken },
    })
  })

  it('lê a caixa vazia como o Google a manda: sem a chave messages', () => {
    assert.deepEqual(mensagens.answer(recording('mensagens-vazia')), {
      kind: 'OK',
      value: { linhas: [], temMais: false },
      empty: true,
    })
  })
})

function partsOf(payload: Record<string, unknown>): unknown[] {
  return Array.isArray(payload.parts) ? payload.parts : []
}

describe('a leitura de uma mensagem', () => {
  it('o texto: a data de chegada em UTC, o tamanho inteiro, os rótulos e os cabeçalhos pelo nome', () => {
    const { body } = recording('mensagem-texto')
    const row = rowOf(body)
    assert.equal(row.internal_date, new Date(Number(body.internalDate)).toISOString())
    assert.equal(row.size_estimate, body.sizeEstimate)
    assert.deepEqual(row.label_ids, body.labelIds)
    assert.deepEqual(
      [row.id, row.thread_id, row.to, row.in_reply_to, row.bcc, row.attachments],
      [body.id, body.threadId, 'conta3@example.com', null, null, []],
    )
    assert.match(String(row.subject), /^Assunto inventado/)
    assert.match(String(row.from), /@example\.com$/)
  })

  it('cabeçalhos: o nome vale em qualquer caixa', () => {
    const row = rowOf(
      mail((payload) => ({
        ...payload,
        headers: [
          { name: 'fRoM', value: 'quem@example.com' },
          { name: 'SUBJECT', value: 'Assunto inventado' },
          { name: 'reply-to', value: 'resposta@example.com' },
        ],
      })),
    )
    assert.deepEqual(
      [row.from, row.subject, row.reply_to],
      ['quem@example.com', 'Assunto inventado', 'resposta@example.com'],
    )
  })

  it('texto: o text/plain decodifica do base64url, com acento', () => {
    const row = rowOf(recording('mensagem-texto').body)
    assert.match(String(row.text), /^Texto inventado \d+ ção$/)
    assert.match(String(row.html), /^Texto inventado \d+ ção$/)
  })

  it('só HTML: o texto fica vazio e o HTML vem decodificado', () => {
    const row = rowOf(recording('mensagem-html').body)
    assert.equal(row.text, null)
    assert.match(String(row.html), /^Texto inventado \d+ ção$/)
  })

  it('o charset da parte decide: ISO-8859-1 lê o acento, e um nome desconhecido lê como UTF-8', () => {
    const latin = rowOf(
      mail((payload) => ({
        ...payload,
        mimeType: 'text/plain',
        parts: undefined,
        headers: [{ name: 'Content-Type', value: 'text/plain; charset="iso-8859-1"' }],
        body: { size: 4, data: b64(Buffer.from('ação', 'latin1')) },
      })),
    )
    assert.equal(latin.text, 'ação')
    const unknown = rowOf(
      mail((payload) => ({
        ...payload,
        mimeType: 'text/plain',
        parts: undefined,
        headers: [{ name: 'Content-Type', value: 'text/plain; charset="inventado-9"' }],
        body: { size: 4, data: b64('ação') },
      })),
    )
    assert.equal(unknown.text, 'ação')
  })
})

describe('os anexos de uma mensagem', () => {
  it('com anexo: a lista tem nome, tipo, tamanho e o id do anexo, sem os bytes', () => {
    const row = rowOf(
      mail((payload) => ({
        ...payload,
        parts: [
          ...partsOf(payload),
          {
            partId: '2',
            mimeType: 'application/pdf',
            filename: 'arquivo1.pdf',
            headers: [],
            body: { attachmentId: 'anexo000001', size: 2048 },
          },
        ],
      })),
    )
    assert.deepEqual(row.attachments, [
      {
        filename: 'arquivo1.pdf',
        mime_type: 'application/pdf',
        size: 2048,
        attachment_id: 'anexo000001',
      },
    ])
    assert.doesNotMatch(JSON.stringify(row), /"data"/)
  })

  it('anexo no corpo: o id do anexo é nulo quando o conteúdo veio em data', () => {
    const row = rowOf(
      mail((payload) => ({
        ...payload,
        parts: [
          ...partsOf(payload),
          {
            partId: '2',
            mimeType: 'text/plain',
            filename: 'arquivo2.txt',
            headers: [],
            body: { size: 12, data: b64('nota inventada') },
          },
        ],
      })),
    )
    assert.deepEqual(row.attachments, [
      { filename: 'arquivo2.txt', mime_type: 'text/plain', size: 12, attachment_id: null },
    ])
    assert.match(String(row.text), /^Texto inventado \d+ ção$/)
  })

  it('um text/plain com nome de arquivo antes do corpo é anexo, e o texto é o do corpo', () => {
    const row = rowOf(
      mail((payload) => ({
        ...payload,
        parts: [
          {
            partId: '0',
            mimeType: 'text/plain',
            filename: 'arquivo3.txt',
            headers: [],
            body: { size: 5, data: b64('nota inventada') },
          },
          ...partsOf(payload),
        ],
      })),
    )
    assert.match(String(row.text), /^Texto inventado \d+ ção$/)
    assert.equal(JSON.stringify(row.attachments).includes('arquivo3.txt'), true)
  })

  it('o id da mensagem é só o que cabe num caminho', () => {
    assert.equal(mensagem.input.safeParse({ id: '../labels' }).success, false)
    assert.equal(mensagem.input.safeParse({ id: 'mensagem000011' }).success, true)
  })
})

describe('os rótulos', () => {
  it('trazem os do sistema, INBOX entre eles, em uma resposta', () => {
    const answered = rotulos.answer(recording('rotulos'))
    assert.equal(answered.kind, 'OK')
    if (answered.kind !== 'OK') return
    assert.ok(answered.value.linhas.some((row) => row.id === 'INBOX'))
    assert.equal(answered.value.temMais, false)
  })
})

describe('as recusas', () => {
  it('sem a caixa de ler: AUTH_REFUSED com o motivo do Google', () => {
    const answered = mensagens.answer(recording('recusa-sem-ler'))
    assert.equal(answered.kind, 'AUTH_REFUSED')
    if (answered.kind !== 'AUTH_REFUSED') return
    assert.equal(answered.native.code, 'insufficientPermissions')
  })

  it('o 403 de cota gravado é espera, e o corpo não diz quanto', () => {
    const answered = mensagem.answer(recording('recusa-cota'))
    assert.equal(answered.kind, 'BUSY')
    if (answered.kind !== 'BUSY') return
    assert.equal(answered.native.code, 'rateLimitExceeded')
    assert.equal(answered.waitMs, null)
  })

  it('um id que o Google não conhece (400) é recusa, não leitura vazia', () => {
    const answered = mensagem.answer(recording('recusa-id-inexistente'))
    assert.notEqual(answered.kind, 'OK')
  })
})
