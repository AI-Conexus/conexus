import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readModelSql } from './public.ts'

function inputsOf(sql: string) {
  const read = readModelSql(sql)
  assert.equal(read.kind, 'QUERY', `${sql} ${JSON.stringify(read)}`)
  return read.kind === 'QUERY' ? read.inputs.map(({ layer, table }) => `${layer}.${table}`) : []
}

for (const [form, sql, inputs] of [
  [
    'with, sem contar o nome da CTE',
    `with v as (select * from current.sankhya_notas), w as (select * from v)
     select * from w where v in (select v from w)`,
    ['current.sankhya_notas'],
  ],
  [
    'junção, com as tabelas em ordem',
    'select * from tratado.notas n left join current.parceiros p on p.id = n.parceiro',
    ['current.parceiros', 'tratado.notas'],
  ],
  [
    'subconsulta',
    `select * from (select * from negocio.venda) v
     where exists (select 1 from current.itens i where i.venda = v.id)`,
    ['current.itens', 'negocio.venda'],
  ],
  ['date_trunc', "select date_trunc('month', dia) from tratado.notas", ['tratado.notas']],
  ['try_cast', 'select try_cast(valor as decimal(10, 2)) from tratado.notas', ['tratado.notas']],
  [
    'expressão x -> x',
    'select transform(itens, x -> x.valor) from tratado.notas',
    ['tratado.notas'],
  ],
  [
    'a mesma tabela duas vezes, com aspas e em maiúsculas',
    'select * from "current"."Itens" union all select * from CURRENT.itens',
    ['current.itens'],
  ],
  [
    'comentário antes, comentário com ponto e vírgula e ponto e vírgula no fim',
    '-- regra; da venda\n/* ; */ select * from current.itens;',
    ['current.itens'],
  ],
  ['consulta sem tabela', 'select 1', []],
] as const) {
  test(`leitor de SQL aceita ${form}`, () => {
    assert.deepEqual(inputsOf(sql), inputs)
  })
}

function readsOf(sql: string) {
  const read = readModelSql(sql)
  assert.equal(read.kind, 'QUERY', `${sql} ${JSON.stringify(read)}`)
  if (read.kind !== 'QUERY') return []
  return read.reads.map(({ layer, table, start, end }) => [layer, table, sql.slice(start, end)])
}

for (const [form, sql, reads] of [
  ['sem aspas', 'select * from tratado.notas', [['tratado', 'notas', 'tratado.notas']]],
  ['com aspas', 'select * from "negocio"."venda"', [['negocio', 'venda', '"negocio"."venda"']]],
  [
    'em maiúsculas e minúsculas misturadas',
    'select * from Tratado."Notas" n join CURRENT.parceiros p on p.id = n.id',
    [
      ['tratado', 'notas', 'Tratado."Notas"'],
      ['current', 'parceiros', 'CURRENT.parceiros'],
    ],
  ],
  [
    'a mesma tabela duas vezes, uma posição para cada',
    'select * from tratado.notas union all select * from "tratado"."notas"',
    [
      ['tratado', 'notas', 'tratado.notas'],
      ['tratado', 'notas', '"tratado"."notas"'],
    ],
  ],
  [
    'depois de comentário e quebra de linha, com o ponto e vírgula do fim fora',
    "-- é 'dele'\nselect *\n  from /* x */ negocio.venda v\n;",
    [['negocio', 'venda', 'negocio.venda']],
  ],
  [
    'a CTE não é uma leitura',
    'with v as (select 1 from current.a) select * from v',
    [['current', 'a', 'current.a']],
  ],
  ['consulta sem tabela', 'select 1', []],
] as const) {
  test(`leitor de SQL dá a posição de cada leitura: ${form}`, () => {
    assert.deepEqual(readsOf(sql), reads)
  })
}

test('leitor de SQL dá posições do SQL que fica, sem o ponto e vírgula do fim', () => {
  const sql = 'select * from tratado.notas;'
  const read = readModelSql(sql)
  assert.equal(read.kind, 'QUERY')
  if (read.kind !== 'QUERY') return
  const [only] = read.reads
  assert.ok(only !== undefined)
  assert.equal(read.sql.slice(only.start, only.end), 'tratado.notas')
})

function sqlOf(sql: string) {
  return Object(readModelSql(sql)).sql
}

test('leitor de SQL tira só o ponto e vírgula do fim, que o dbt-athena deixaria dentro do create table', () => {
  assert.equal(
    sqlOf('-- regra; da venda\n/* ; */ select * from current.itens;'),
    '-- regra; da venda\n/* ; */ select * from current.itens',
  )
  assert.equal(sqlOf('select 1 ;  \n -- fim\n'), 'select 1   \n -- fim\n')
  assert.equal(sqlOf("select ';' as x"), "select ';' as x")
})

test('leitor de SQL não escreve no console ao ler um join ... on true', (t) => {
  const written = (['log', 'warn', 'error'] as const).map((level) =>
    t.mock.method(console, level, () => undefined),
  )
  assert.deepEqual(inputsOf('select * from current.a join current.b on true'), [
    'current.a',
    'current.b',
  ])
  assert.deepEqual(
    written.map((method) => method.mock.callCount()),
    [0, 0, 0],
  )
})

for (const sql of [
  "select * from {{ ref('notas') }}",
  'select 1 {% if true %}',
  'select 1 {# nota #}',
]) {
  test(`leitor de SQL recusa Jinja: ${sql}`, () => {
    assert.deepEqual(readModelSql(sql), {
      kind: 'REFUSED',
      code: 'TREATMENT_SQL_TEMPLATE',
      detail: {},
    })
  })
}

test('leitor de SQL recusa o SQL que não abre, com a linha e a coluna', () => {
  assert.deepEqual(readModelSql('select *\nfrom current.a\nwhere ('), {
    kind: 'REFUSED',
    code: 'TREATMENT_SQL_INVALID',
    detail: { position: { line: 3, column: 8 } },
  })
})

for (const sql of [
  'select 1; select 2',
  'select * from current.a; delete from current.a',
  'select * from current.a select * from current.b',
  'insert into current.a select 1',
  'table current.a',
  '(select * from current.a)',
  '',
  '-- só um comentário',
]) {
  test(`leitor de SQL recusa o que não é uma consulta só: ${JSON.stringify(sql)}`, () => {
    assert.deepEqual(readModelSql(sql), {
      kind: 'REFUSED',
      code: 'TREATMENT_SQL_NOT_A_QUERY',
      detail: {},
    })
  })
}

for (const [sql, table] of [
  ['select * from sankhya_notas', 'sankhya_notas'],
  ['select * from raw.sankhya_notas', 'raw.sankhya_notas'],
  ['select * from awsdatacatalog.current.a', 'awsdatacatalog.current.a'],
  ['select * from "current.a"', '"current.a"'],
  ['select * from current.a union table raw.b', 'raw.b'],
  ['select * from current.a where k in (select k from raw.b)', 'raw.b'],
  ['with x as (select 1) select * from raw.x', 'raw.x'],
  ['with "raw.x" as (select 1) select * from raw.x', '"raw.x"'],
  ['with `raw.x` as (select 1) select * from raw.x', '`raw.x`'],
  ['select * from (with y as (select 1) select * from y) s, y', 'y'],
  ['with recursive r(n) as (select 1 union all select n + 1 from r) select * from r', 'r'],
] as const) {
  test(`leitor de SQL recusa a tabela sem área ou fora das três áreas: ${sql}`, () => {
    assert.deepEqual(readModelSql(sql), {
      kind: 'REFUSED',
      code: 'TREATMENT_INPUT_UNQUALIFIED',
      detail: { table },
    })
  })
}
