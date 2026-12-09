import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lakeNameOf } from './tables.ts'
import type { TableDeclaration } from './tables.ts'
import { LakeTableName, moldTests, TreatedTestId, treatedSelect } from './tables-treated.ts'
import { treatedColumnType } from './tables-treated-type.ts'

test('o SELECT de um molde lê a atual, dá a cada coluna o nome e o tipo declarados, sem filtro nem junção', () => {
  const sql = treatedSelect(lakeNameOf('armazem_', 'notas'), {
    description: 'Notas.',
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
      'FROM "current"."armazem_notas"',
    ].join('\n'),
  )
})

test('um nome no lago fora do formato não vira nome', () => {
  for (const name of ['Notas', '1notas', 'notas"."outra', `n${'x'.repeat(60)}`])
    assert.equal(LakeTableName.safeParse(name).success, false, name)
})

test('o tipo de uma coluna tratada, em um vocabulário só: o da cópia quando o molde mantém, o do cast quando converte', () => {
  const kept = {
    text: 'texto',
    numeric: 'número',
    bigint: 'número',
    date: 'data',
    timestamp: 'data e hora',
    boolean: 'verdadeiro ou falso',
    json: 'JSON',
    binary: 'binário',
  }
  for (const [copied, word] of Object.entries(kept))
    assert.equal(treatedColumnType('KEEP', copied), word, copied)
  assert.equal(treatedColumnType('KEEP', null), null)
  assert.equal(treatedColumnType('KEEP', 'inventado'), null)
  assert.equal(treatedColumnType('TEXT', 'bigint'), 'texto')
  assert.equal(treatedColumnType('INTEGER', null), 'número')
  assert.equal(treatedColumnType('DATE', 'text'), 'data')
  assert.equal(treatedColumnType('TIMESTAMP', 'text'), 'data e hora')
})

function molded(
  key: readonly string[],
  columns: readonly { column: string; as: string }[],
  tests?: unknown,
) {
  return {
    name: 'notas',
    key,
    treated: {
      description: 'Notas.',
      columns: columns.map((each) => ({ ...each, cast: 'KEEP' })),
      ...(tests === undefined ? {} : { tests }),
    },
  } as unknown as TableDeclaration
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
  const declared = {
    id: 'status_aceito',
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
  assert.deepEqual(moldTests({ name: 'notas', key: ['NUNOTA'] } as unknown as TableDeclaration), [])
})

test('o id de um teste segue o formato e é marcado ao ser lido', () => {
  for (const id of ['Chave', '1chave', 'chave-unica', '', `a${'x'.repeat(80)}`])
    assert.equal(TreatedTestId.safeParse(id).success, false, id)
  assert.equal(TreatedTestId.safeParse('chave_unica').success, true)
})
