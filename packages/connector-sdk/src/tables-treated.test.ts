import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lakeNameOf } from './tables-names.ts'
import type { TreatedColumn, TreatedTest } from './tables-treated.ts'
import { LakeTableName, moldTests, TreatedTestId, treatedSelect } from './tables-treated.ts'
import { treatedColumnType } from './tables-treated-type.ts'

test('o SELECT de um molde lê a atual, dá a cada coluna o nome e o tipo declarados, sem filtro nem junção', () => {
  const sql = treatedSelect(lakeNameOf('armazem_', 'notas'), {
    description: { 'pt-BR': 'Notas.', en: 'Invoices.' },
    columns: [
      { column: 'nunota', as: 'nota', cast: 'KEEP' },
      { column: 'numnota', as: 'numero', cast: 'TEXT' },
      { column: 'codemp', as: 'empresa', cast: 'INTEGER' },
      { column: 'dtneg', as: 'negociada', cast: 'DATE' },
      { column: 'dtalter', as: 'alterada', cast: 'TIMESTAMP' },
    ],
  })
  assert.equal(
    sql,
    [
      'SELECT',
      '  "nunota" AS "nota",',
      '  CAST("numnota" AS VARCHAR) AS "numero",',
      '  CAST("codemp" AS INTEGER) AS "empresa",',
      '  CAST("dtneg" AS DATE) AS "negociada",',
      '  CAST("dtalter" AS TIMESTAMP(6)) AS "alterada"',
      'FROM "bronze"."armazem_notas"',
    ].join('\n'),
  )
})

test('um nome no lago fora do formato não vira nome', () => {
  for (const name of ['Notas', '1notas', 'notas"."outra', `n${'x'.repeat(60)}`])
    assert.equal(LakeTableName.safeParse(name).success, false, name)
})

test('o tipo de uma coluna tratada, em um vocabulário só: o da cópia quando o molde mantém, o do cast quando converte', () => {
  function words(portuguese: string, english: string) {
    return { 'pt-BR': portuguese, en: english }
  }
  const text = words('texto', 'text')
  const number = words('número', 'number')
  const date = words('data', 'date')
  const moment = words('data e hora', 'date and time')
  const kept = {
    text,
    numeric: number,
    bigint: number,
    date,
    timestamp: moment,
    boolean: words('verdadeiro ou falso', 'true or false'),
    json: words('JSON', 'JSON'),
    binary: words('binário', 'binary'),
  }
  for (const [copied, word] of Object.entries(kept))
    assert.deepEqual(treatedColumnType('KEEP', copied), word, copied)
  assert.equal(treatedColumnType('KEEP', null), null)
  assert.equal(treatedColumnType('KEEP', 'inventado'), null)
  assert.deepEqual(treatedColumnType('TEXT', 'bigint'), text)
  assert.deepEqual(treatedColumnType('INTEGER', null), number)
  assert.deepEqual(treatedColumnType('DATE', 'text'), date)
  assert.deepEqual(treatedColumnType('TIMESTAMP', 'text'), moment)
})

function molded(
  key: readonly string[],
  columns: readonly { column: string; as: string }[],
  tests?: readonly TreatedTest[],
) {
  return {
    key,
    treated: {
      description: { 'pt-BR': 'Notas.', en: 'Invoices.' },
      columns: columns.map((each): TreatedColumn => ({ ...each, cast: 'KEEP' })),
      ...(tests === undefined ? {} : { tests }),
    },
  }
}

test('a chave dá os testes: um NOT_NULL por coluna da chave e um UNIQUE sobre ela, BLOCK, pelo as da coluna do molde que casa sem diferenciar caixa', () => {
  const tests = moldTests(
    molded(
      ['NUNOTA', 'SEQUENCIA'],
      [
        { column: 'sequencia', as: 'seq' },
        { column: 'nunota', as: 'nota' },
      ],
    ),
  )
  assert.deepEqual(tests, [
    { id: 'chave_nao_vazia_nota', level: 'BLOCK', kind: 'NOT_NULL', column: 'nota' },
    { id: 'chave_nao_vazia_seq', level: 'BLOCK', kind: 'NOT_NULL', column: 'seq' },
    { id: 'chave_unica', level: 'BLOCK', kind: 'UNIQUE', columns: ['nota', 'seq'] },
  ])
  assert.equal(TreatedTestId.safeParse(tests[0]?.id).success, true)
})

test('os testes do molde: os da chave primeiro, depois os declarados; sem molde, nenhum', () => {
  const declared: TreatedTest = {
    id: TreatedTestId.parse('status_aceito'),
    level: 'WARN',
    kind: 'ACCEPTED_VALUES',
    column: 'nota',
    values: ['A'],
  }
  const tests = moldTests(molded(['NUNOTA'], [{ column: 'nunota', as: 'nota' }], [declared]))
  assert.deepEqual(
    tests.map(({ id }) => id),
    ['chave_nao_vazia_nota', 'chave_unica', 'status_aceito'],
  )
  assert.deepEqual(moldTests({ key: ['NUNOTA'] }), [])
})

test('o id de um teste segue o formato e é marcado ao ser lido', () => {
  for (const id of ['Chave', 'a__b', '1chave', 'chave-unica', '', `a${'x'.repeat(80)}`])
    assert.equal(TreatedTestId.safeParse(id).success, false, id)
  assert.equal(TreatedTestId.safeParse('chave_unica').success, true)
})
