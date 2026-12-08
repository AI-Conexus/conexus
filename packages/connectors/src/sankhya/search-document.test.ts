import assert from 'node:assert/strict'
import { test } from 'node:test'
import { requestOf } from '@conexus/connector-sdk'
import { SENT_AT } from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { buscarParceiros } from './operations/buscas.ts'
import { isOneReadStatement } from './read-only-sql.ts'
import { codes, withDouble } from './test-search.ts'

test('o documento acha o CPF, o CNPJ de dígitos e o CNPJ com letras, digitado em maiúsculas ou não', async () => {
  await withDouble(async (read) => {
    for (const [documento, codigo] of [
      ['11122233344', 202],
      ['99999999000303', 203],
      ['12ABC34501DE35', 204],
      ['12abc34501de35', 204],
      ['12aBc34501De35', 204],
    ] as const) {
      assert.deepEqual(
        codes(await read(buscarParceiros, { documento }), 'codigoParceiro'),
        [codigo],
        documento,
      )
    }
  })
})

test('o documento entra na consulta: outro texto é recusado com a frase, e um CNPJ de letras segue sendo uma leitura', () => {
  const sentence =
    'O documento é o CPF, de 11 dígitos, ou o CNPJ, de 14 caracteres (12 letras ou dígitos e 2 dígitos no fim), sem ponto, barra nem traço.'
  const sample = '12ABC34501DE35'
  // Every ASCII character that is not a letter or a digit, the non-ASCII ones that upper-case into
  // an ASCII letter, and digits of other scripts.
  const others = [
    ...Array.from({ length: 128 }, (_, code) => String.fromCharCode(code)).filter(
      (each) => !/[0-9A-Za-z]/.test(each),
    ),
    // The long s, the dotless i and the Kelvin sign, then letters and digits outside ASCII.
    ...['\u017F', '\u0131', '\u212A', 'ß', 'Á', 'ç', '１', 'Ａ', '٣', '\u2028', '\u2029'],
  ]
  const refused = [
    ...others.flatMap((each) =>
      [0, 5, 11, 13].map((at) => sample.slice(0, at) + each + sample.slice(at + 1)),
    ),
    ...others.map((each) => sample + each),
    '',
    '1112223334A',
    '12ABC34501DE3',
    '12ABC34501DE355',
    '12ABC34501DEA5',
    '12ABC34501DE3A',
    '12.ABC.345/01DE-35',
    "' OR '1'='1' --",
  ]
  for (const documento of refused) {
    const parsed = buscarParceiros.input.safeParse({ documento })
    assert.deepEqual(
      parsed.error?.issues.map((issue) => issue.message),
      [sentence],
      JSON.stringify(documento),
    )
  }
  for (const documento of ['droptable00035', 'DELETEFROMQQ35', 'qqqqqqqqqqqq35']) {
    const { body } = requestOf(buscarParceiros, { documento }, { ref: null }, SENT_AT)
    const { requestBody } = z.object({ requestBody: z.object({ sql: z.string() }) }).parse(body)
    assert.equal(requestBody.sql.includes(`CGC_CPF = '${documento.toUpperCase()}'`), true)
    assert.equal(isOneReadStatement(requestBody.sql), true, documento)
  }
})
