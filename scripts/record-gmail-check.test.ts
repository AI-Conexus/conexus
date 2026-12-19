import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertNothingLeft } from './record-gmail-leaks.ts'

function b64url(text: string) {
  return Buffer.from(text).toString('base64url')
}

test('a verificação acha o original que sobra, em todas as formas', () => {
  const originals = new Set([
    'Ana Silva <ana@example.com>',
    'CPF 123.456.789-00 tel (11) 98765-4321',
    'empresa.com.br',
  ])
  const allowed = new Set(['Texto inventado 1', 'conta1@example.com'])
  const standard = Buffer.from('fale com Ana Silva ??>>').toString('base64')
  assert.match(standard, /[+/]/)
  const forms: Record<string, unknown> = {
    'texto puro': { snippet: 'oi Ana' },
    'palavra do nome em outro caso': { snippet: 'oi SILVA' },
    base64url: { data: b64url('oi Ana Silva') },
    'base64 duplo': { data: b64url(b64url('oi Ana Silva')) },
    'base64 padrão': { raw: b64url(`Content-Transfer-Encoding: base64\r\n\r\n${standard}`) },
    'palavra RFC 2047 B': { headers: [{ name: 'From', value: '=?UTF-8?B?QW5hIFNpbHZh?=' }] },
    'palavra RFC 2047 Q': { headers: [{ name: 'From', value: '=?UTF-8?Q?Ana_Silva?=' }] },
    'parâmetro do Content-Type': { value: 'application/pdf; name="Boleto Silva.pdf"' },
    cpf: { snippet: 'doc 12345678900' },
    telefone: { snippet: 'tel 11 987654321' },
    hd: { hd: 'empresa.com.br' },
    endereço: { email: 'alguem@exemplo.org' },
    'endereço em base64url': { data: b64url('alguem@exemplo.org') },
  }
  for (const [form, body] of Object.entries(forms))
    assert.throws(() => assertNothingLeft(body, originals, allowed), /nothing is saved/, form)
  assert.doesNotThrow(() =>
    assertNothingLeft(
      { snippet: 'Texto inventado 1', email: 'conta1@example.com' },
      originals,
      allowed,
    ),
  )
})

test('uma palavra que a própria troca escreveu ou manteve não é vazamento', () => {
  assert.doesNotThrow(() =>
    assertNothingLeft(
      { snippet: 'Texto inventado 1' },
      new Set(['Texto de Ana']),
      new Set(['Texto inventado 1']),
    ),
  )
  assert.throws(
    () => assertNothingLeft({ snippet: 'Texto inventado 1' }, new Set(['Texto de Ana']), new Set()),
    /nothing is saved/,
  )
})

test('um e-mail ou uma chave que sobra, mesmo escondido, recusa a troca', () => {
  for (const hidden of ['alguem@exemplo.org', 'ya29.invented-token-value'])
    assert.throws(
      () => assertNothingLeft({ data: b64url(`oi ${hidden}`) }, new Set(), new Set()),
      /key or an address/,
    )
})
