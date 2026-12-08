import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Operation } from '@conexus/connector-sdk'
import { requestOf } from '@conexus/connector-sdk'
import { SENT_AT } from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { SEARCH_PAGE_ROWS } from '../index.ts'
import { queryRequest } from './door.ts'
import { buscarParceiros, buscarProdutos, buscarVendedores } from './operations/buscas.ts'
import { estoqueDosProdutos } from './operations/buscas-estoque.ts'
import { isOneReadStatement } from './read-only-sql.ts'
import { codes, rowsOf, withDouble } from './test-search.ts'

const TOTAL_PARCEIROS = 4 + 8 + 45

test('parceiro por parte do nome: com ou sem acento, em qualquer caixa, em nome ou razão social', async () => {
  await withDouble(async (read) => {
    for (const nome of ['sao', 'SÃO', 'São', 'sÃo']) {
      assert.deepEqual(
        codes(await read(buscarParceiros, { nome }), 'codigoParceiro'),
        [200, 201],
        nome,
      )
    }
    assert.deepEqual(codes(await read(buscarParceiros, { nome: 'joao' }), 'codigoParceiro'), [206])
    // The legal name is searched too: "comercio" is only in the legal name of 206, kept in mixed case with a lower-case accent.
    assert.deepEqual(
      codes(await read(buscarParceiros, { nome: 'comercio' }), 'codigoParceiro'),
      [205, 206],
    )
  })
})

test('o nome com aspa, %, _ ou barra procura esse texto e nunca vira curinga nem SQL', async () => {
  await withDouble(async (read) => {
    assert.deepEqual(
      codes(await read(buscarParceiros, { nome: "d'agua" }), 'codigoParceiro'),
      [203],
    )
    assert.deepEqual(codes(await read(buscarParceiros, { nome: '100%' }), 'codigoParceiro'), [204])
    assert.deepEqual(
      codes(await read(buscarParceiros, { nome: 'loja_um' }), 'codigoParceiro'),
      [205],
    )
    // Unescaped, `__` would stand for any two letters and `%%` for everything.
    for (const nome of ['__', '%%', '\\\\', "x' OR '1'='1", "''"]) {
      assert.deepEqual(rowsOf(await read(buscarParceiros, { nome })).linhas, [], nome)
    }
  })
})

const BY_NAME: readonly Operation<unknown, unknown>[] = [
  buscarParceiros,
  buscarProdutos,
  buscarVendedores,
]

test('o colchete na busca: [ e ] procuram esse texto, nunca uma classe do SQL Server', async () => {
  await withDouble(async (read) => {
    // Unescaped, `[A]` is any name with an A and `[^Z]` any name at all.
    for (const nome of ['[a]', '[^z]', '[a-z]'])
      for (const operation of BY_NAME)
        assert.deepEqual(
          rowsOf(await read(operation, { nome })).linhas,
          [],
          `${operation.id} ${nome}`,
        )
    assert.deepEqual(
      codes(await read(buscarParceiros, { nome: '[centro]' }), 'codigoParceiro'),
      [207],
    )
  })
})

test('a página padrão: sem limite, cada busca traz as linhas que o kit exporta e o resumo diz esse número', async () => {
  await withDouble(async (read) => {
    // The double holds less than a page of salespeople.
    for (const operation of BY_NAME.filter((each) => each !== buscarVendedores)) {
      const page = rowsOf(await read(operation, {}))
      assert.deepEqual([page.linhas.length, page.temMais], [SEARCH_PAGE_ROWS, true], operation.id)
    }
    for (const operation of BY_NAME)
      assert.match(operation.summary, new RegExp(`até ${SEARCH_PAGE_ROWS} linhas`), operation.id)
  })
})

test('um texto hostil ou fora de faixa é recusado antes de qualquer chamada, e o SQL que sai passa no filtro de leitura', async () => {
  for (const nome of [
    '--',
    'a--b',
    'a/*b',
    'a*/b',
    'a;b',
    'a\nb',
    'a\tb',
    'a\u0000b',
    'a\u2028b',
    'a\u2029b',
    'x',
    'y'.repeat(61),
    ' ',
    '  x  ',
  ]) {
    assert.equal(buscarParceiros.input.safeParse({ nome }).success, false, JSON.stringify(nome))
  }
  for (const bad of [
    { documento: '1234567890' },
    { documento: '123456789012' },
    { documento: '12.345.678/0001-90' },
    { limite: 0 },
    { limite: 101 },
    { codigos: [] },
    { codigos: Array.from({ length: 101 }, (_, at) => at) },
    { codigos: [-1] },
    { codigos: [1.5] },
    { depoisDe: -1 },
    { papel: 'vendedor' },
    { telefone: '1' },
  ]) {
    assert.equal(buscarParceiros.input.safeParse(bad).success, false, JSON.stringify(bad))
  }
  assert.equal(
    buscarProdutos.input.safeParse({ grupos: Array.from({ length: 51 }, (_, at) => at) }).success,
    false,
  )
  assert.equal(estoqueDosProdutos.input.safeParse({}).success, false)
  assert.equal(
    estoqueDosProdutos.input.safeParse({ codigos: Array.from({ length: 51 }, (_, at) => at) })
      .success,
    false,
  )
  const hostile = [
    "D'AGUA",
    "x' OR '1'='1",
    'drop table',
    'delete from x',
    'insert',
    'qq',
    "faq'",
    '100%',
    'a_b',
    'a\\b',
  ]
  for (const nome of hostile) {
    for (const operation of [buscarParceiros, buscarProdutos, buscarVendedores]) {
      const { body } = requestOf(operation, { nome }, { ref: null }, SENT_AT)
      const { requestBody } = z.object({ requestBody: z.object({ sql: z.string() }) }).parse(body)
      assert.equal(isOneReadStatement(requestBody.sql), true, `${operation.id} ${nome}`)
    }
  }
  assert.throws(() => queryRequest('DELETE FROM TGFPAR'), z.ZodError)
})

test('a busca de parceiros combina os filtros com E: documento, papel, ativo, códigos e faixa', async () => {
  await withDouble(async (read) => {
    async function ids(input: object) {
      return codes(await read(buscarParceiros, input), 'codigoParceiro')
    }
    assert.deepEqual(await ids({ documento: '99999999000303' }), [203])
    assert.deepEqual(await ids({ papel: 'fornecedor' }), [201, 203, 204])
    assert.deepEqual(await ids({ papel: 'fornecedor', nome: 'sao' }), [201])
    assert.deepEqual(await ids({ ativo: false }), [205])
    assert.deepEqual(await ids({ codigos: [206, 100, 999] }), [100, 206])
    assert.deepEqual(await ids({ deCodigo: 101, ateCodigo: 103 }), [101, 102, 103])
    assert.deepEqual(await ids({ deCodigo: 300, ateCodigo: 301, ativo: true }), [300, 301])
    const [first] = rowsOf(await read(buscarParceiros, { documento: '99999999000303' })).linhas
    assert.deepEqual(first, {
      codigoParceiro: 203,
      nome: "D'AGUA CLARA DISTRIBUIDORA",
      razaoSocial: "D'AGUA CLARA DISTRIBUIDORA",
      documento: '99999999000303',
      tipoPessoa: 'J',
      ativo: true,
      cliente: true,
      fornecedor: true,
    })
  })
})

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

test('paginar com depoisDe percorre todos os parceiros em ordem, sem perder nem repetir, e temMais é exato', async () => {
  await withDouble(async (read) => {
    const seen: unknown[] = []
    let after: number | undefined
    let pages = 0
    for (;;) {
      const page = rowsOf(
        await read(buscarParceiros, after === undefined ? {} : { depoisDe: after }),
      )
      assert.ok(page.linhas.length <= 20, 'the default is the 20 rows the model reads')
      seen.push(...page.linhas.map((row) => row.codigoParceiro))
      pages += 1
      if (!page.temMais) break
      after = z.number().parse(seen.at(-1))
    }
    assert.equal(seen.length, TOTAL_PARCEIROS)
    assert.equal(new Set(seen).size, TOTAL_PARCEIROS)
    assert.deepEqual(
      seen,
      seen.toSorted((a, b) => z.number().parse(a) - z.number().parse(b)),
    )
    assert.equal(pages, 3)
    const exact = rowsOf(await read(buscarParceiros, { limite: TOTAL_PARCEIROS }))
    assert.deepEqual([exact.linhas.length, exact.temMais], [TOTAL_PARCEIROS, false])
    const short = rowsOf(await read(buscarParceiros, { limite: TOTAL_PARCEIROS - 1 }))
    assert.deepEqual([short.linhas.length, short.temMais], [TOTAL_PARCEIROS - 1, true])
  })
})

test('produtos por nome, referência, lista, faixa e grupo, com o grupo e a unidade', async () => {
  await withDouble(async (read) => {
    async function ids(input: object) {
      return codes(await read(buscarProdutos, input), 'codigoProduto')
    }
    assert.deepEqual(await ids({ nome: 'pao' }), [10, 12, 200])
    assert.deepEqual(await ids({ nome: 'ACUCAR' }), [201])
    assert.deepEqual(await ids({ referencia: 'cf-' }), [202])
    const ten = Array.from({ length: 10 }, (_, at) => 400 + at)
    assert.deepEqual(await ids({ codigos: ten.toReversed() }), ten)
    assert.deepEqual(await ids({ deCodigo: 400, ateCodigo: 409 }), ten)
    assert.deepEqual(await ids({ grupos: [3] }), [203])
    assert.deepEqual(await ids({ grupos: [1, 3], ativo: true }), [200])
    const [row] = rowsOf(await read(buscarProdutos, { codigos: [202] })).linhas
    assert.deepEqual(row, {
      codigoProduto: 202,
      nome: 'CAFÉ TORRADO 500G',
      referencia: 'CF-500',
      codigoGrupo: 2,
      grupo: 'MERCEARIA',
      unidade: 'UN',
      marca: 'MARCA TESTE',
      ativo: true,
    })
    const page = rowsOf(await read(buscarProdutos, { depoisDe: 203, limite: 5 }))
    assert.deepEqual(
      page.linhas.map((each) => each.codigoProduto),
      [400, 401, 402, 403, 404],
    )
    assert.equal(page.temMais, true)
  })
})

test('vendedores por apelido, lista e ativo', async () => {
  await withDouble(async (read) => {
    async function ids(input: object) {
      return codes(await read(buscarVendedores, input), 'codigoVendedor')
    }
    assert.deepEqual(await ids({ nome: 'ze' }), [20])
    assert.deepEqual(await ids({ nome: 'lucia' }), [21])
    assert.deepEqual(await ids({ ativo: false }), [22])
    assert.deepEqual(await ids({ codigos: [2, 3, 99] }), [2, 3])
    assert.deepEqual(await ids({ depoisDe: 5, limite: 2 }), [20, 21])
  })
})

test('o estoque de vários produtos numa chamada: o saldo, o reservado e o disponível por empresa e local', async () => {
  await withDouble(async (read) => {
    // Ten products, five with stock: a product with no line in TGFEST brings no line.
    const lines = rowsOf(
      await read(estoqueDosProdutos, { codigos: [400, 201, 11, 200, 10, 12, 13, 202, 203, 401] }),
    ).linhas
    assert.deepEqual(
      lines.map((each) => `${each.codigoProduto}/${each.codigoEmpresa}/${each.codigoLocal}`),
      ['10/1/1', '10/1/2', '11/1/1', '11/2/1', '12/1/1', '12/1/1', '200/1/1', '201/1/1'],
    )
    assert.deepEqual(lines[2], {
      codigoProduto: 11,
      codigoEmpresa: 1,
      codigoLocal: 1,
      controle: 'L1',
      tipo: 'P',
      codigoParceiro: 0,
      estoque: 12.5,
      reservado: 2.5,
      disponivel: 10,
    })
    const only = rowsOf(
      await read(estoqueDosProdutos, { codigos: [10, 11], codigoEmpresa: 2 }),
    ).linhas
    assert.deepEqual(
      only.map((each) => each.codigoProduto),
      [11],
    )
    const place = rowsOf(await read(estoqueDosProdutos, { codigos: [10], codigoLocal: 2 })).linhas
    assert.deepEqual(
      place.map((each) => each.codigoLocal),
      [2],
    )
    const third = rowsOf(await read(estoqueDosProdutos, { codigos: [12] })).linhas
    assert.deepEqual(
      third.map((each) => [each.tipo, each.codigoParceiro]),
      [
        ['P', 0],
        ['T', 201],
      ],
    )
  })
})

test('uma busca sem resposta é OK vazio, e a consulta recusada pelo Sankhya é recusa, nunca lista vazia', async () => {
  await withDouble(async (read, fake) => {
    assert.partialDeepStrictEqual(await read(buscarParceiros, { nome: 'zzzz' }), {
      kind: 'OK',
      empty: true,
      value: { linhas: [], temMais: false },
    })
    fake.switches.refuse.add('consultar')
    assert.equal((await read(buscarParceiros, {})).kind, 'REFUSED')
    assert.equal((await read(estoqueDosProdutos, { codigos: [10] })).kind, 'REFUSED')
  })
})
