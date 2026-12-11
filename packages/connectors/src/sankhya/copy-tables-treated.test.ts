import assert from 'node:assert/strict'
import { test } from 'node:test'
import { moldTests } from '@conexus/connector-sdk'
import { tableReachOf } from '@conexus/connector-sdk/testing'
import { discoverTables, lakeNameOf, treatedSelect } from '../index.ts'
import { sankhyaFake } from '../testing.ts'
import { sankhya } from './definition.ts'
import { tableOf } from './test-copy-tables.ts'

test('o Sankhya trata as quatro tabelas de venda, cada coluna lida de uma que a tabela copiada tem, e a data da negociação em DATE', async () => {
  const found = await discoverTables(await tableReachOf(sankhya, sankhyaFake()))
  const treated = found.flatMap(({ declaration: { name, treated }, columns }) => {
    if (treated === undefined) return []
    assert.ok(treated.description['pt-BR'] !== treated.description.en, name)
    const source = new Set(columns?.map((column) => column.name.toLowerCase()))
    const read = treated.columns.map(({ column, as, cast }) => {
      assert.ok(source.has(column), `${name}: ${column}`)
      assert.equal(as, column)
      return cast === 'KEEP' ? column : `${column}:${cast}`
    })
    return [[name, read.join(' ')]]
  })
  assert.deepEqual(Object.fromEntries(treated), {
    notas:
      'nunota numnota codemp codtipoper tipmov statusnota dtneg:DATE codparc codvend vlrnota dtalter',
    notas_itens: 'nunota sequencia codprod qtdneg vlrunit vlrtot codvol dtalter',
    parceiros: 'codparc nomeparc razaosocial cgc_cpf tippessoa ativo cliente fornecedor dtalter',
    produtos: 'codprod descrprod referencia codgrupoprod codvol marca ativo dtalter',
  })
  const notas = tableOf('notas').treated ?? assert.fail()
  const sql = treatedSelect(lakeNameOf('sankhya__', 'notas'), notas)
  assert.ok(sql.includes('\n  CAST("dtneg" AS DATE) AS "dtneg",\n'), sql)
  assert.ok(sql.includes('\n  "vlrnota" AS "vlrnota",\n'), sql)
})

test('o Sankhya declara as três relações do molde, todas WARN, e o resto dos testes é a chave, BLOCK', () => {
  const relations = ['notas', 'notas_itens', 'parceiros', 'produtos'].flatMap((name) =>
    moldTests(tableOf(name)).flatMap((test) =>
      test.kind === 'RELATIONSHIP'
        ? [`${name}.${test.column} -> ${test.to.table}.${test.to.column} ${test.level}`]
        : [],
    ),
  )
  assert.deepEqual(relations, [
    'notas.codparc -> parceiros.codparc WARN',
    'notas_itens.nunota -> notas.nunota WARN',
    'notas_itens.codprod -> produtos.codprod WARN',
  ])
  for (const name of ['notas', 'notas_itens', 'parceiros', 'produtos']) {
    const mold = tableOf(name).treated ?? assert.fail(name)
    const own = new Set(mold.columns.map(({ as }) => as))
    for (const test of moldTests(tableOf(name))) {
      if (test.kind === 'RELATIONSHIP') {
        assert.equal(test.level, 'WARN', test.id)
        const target = tableOf(test.to.table).treated ?? assert.fail(test.to.table)
        assert.ok(
          target.columns.some(({ as }) => as === test.to.column),
          test.id,
        )
        assert.ok(own.has(test.column), test.id)
      } else assert.equal(test.level, 'BLOCK', test.id)
    }
  }
  assert.deepEqual(
    moldTests(tableOf('notas_itens')).map(({ id }) => id),
    [
      'chave_nao_vazia_nunota',
      'chave_nao_vazia_sequencia',
      'chave_unica',
      'nota_existe',
      'produto_existe',
    ],
  )
})
