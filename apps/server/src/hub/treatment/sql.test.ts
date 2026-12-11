import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readModelSql, tablesNamedIn } from './public.ts'

function inputsOf(sql: string) {
  const read = readModelSql(sql)
  assert.equal(read.kind, 'QUERY', `${sql} ${JSON.stringify(read)}`)
  return read.kind === 'QUERY' ? read.inputs.map(({ layer, table }) => `${layer}.${table}`) : []
}

for (const [form, sql, inputs] of [
  [
    'with, sem contar o nome da CTE',
    `with v as (select * from bronze.sankhya__notas), w as (select * from v)
     select * from w where v in (select v from w)`,
    ['bronze.sankhya__notas'],
  ],
  [
    'junção, com as tabelas em ordem',
    'select * from silver.notas n left join bronze.parceiros p on p.id = n.parceiro',
    ['bronze.parceiros', 'silver.notas'],
  ],
  [
    'subconsulta',
    `select * from (select * from gold.venda) v
     where exists (select 1 from bronze.itens i where i.venda = v.id)`,
    ['bronze.itens', 'gold.venda'],
  ],
  ['date_trunc', "select date_trunc('month', dia) from silver.notas", ['silver.notas']],
  ['try_cast', 'select try_cast(valor as decimal(10, 2)) from silver.notas', ['silver.notas']],
  ['expressão x -> x', 'select transform(itens, x -> x.valor) from silver.notas', ['silver.notas']],
  [
    'a mesma tabela duas vezes, com aspas e em maiúsculas',
    'select * from "bronze"."Itens" union all select * from BRONZE.itens',
    ['bronze.itens'],
  ],
  [
    'comentário antes, comentário com ponto e vírgula e ponto e vírgula no fim',
    '-- regra; da venda\n/* ; */ select * from bronze.itens;',
    ['bronze.itens'],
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
  ['sem aspas', 'select * from silver.notas', [['silver', 'notas', 'silver.notas']]],
  ['com aspas', 'select * from "gold"."venda"', [['gold', 'venda', '"gold"."venda"']]],
  [
    'em maiúsculas e minúsculas misturadas',
    'select * from Silver."Notas" n join BRONZE.parceiros p on p.id = n.id',
    [
      ['silver', 'notas', 'Silver."Notas"'],
      ['bronze', 'parceiros', 'BRONZE.parceiros'],
    ],
  ],
  [
    'a mesma tabela duas vezes, uma posição para cada',
    'select * from silver.notas union all select * from "silver"."notas"',
    [
      ['silver', 'notas', 'silver.notas'],
      ['silver', 'notas', '"silver"."notas"'],
    ],
  ],
  [
    'depois de comentário e quebra de linha, com o ponto e vírgula do fim fora',
    "-- é 'dele'\nselect *\n  from /* x */ gold.venda v\n;",
    [['gold', 'venda', 'gold.venda']],
  ],
  [
    'a CTE não é uma leitura',
    'with v as (select 1 from bronze.a) select * from v',
    [['bronze', 'a', 'bronze.a']],
  ],
  ['consulta sem tabela', 'select 1', []],
] as const) {
  test(`leitor de SQL dá a posição de cada leitura: ${form}`, () => {
    assert.deepEqual(readsOf(sql), reads)
  })
}

test('leitor de SQL dá posições do SQL que fica, sem o ponto e vírgula do fim', () => {
  const sql = 'select * from silver.notas;'
  const read = readModelSql(sql)
  assert.equal(read.kind, 'QUERY')
  if (read.kind !== 'QUERY') return
  const [only] = read.reads
  assert.ok(only !== undefined)
  assert.equal(read.sql.slice(only.start, only.end), 'silver.notas')
})

function sqlOf(sql: string) {
  return Object(readModelSql(sql)).sql
}

test('leitor de SQL tira só o ponto e vírgula do fim, que o dbt-athena deixaria dentro do create table', () => {
  assert.equal(
    sqlOf('-- regra; da venda\n/* ; */ select * from bronze.itens;'),
    '-- regra; da venda\n/* ; */ select * from bronze.itens',
  )
  assert.equal(sqlOf('select 1 ;  \n -- fim\n'), 'select 1   \n -- fim\n')
  assert.equal(sqlOf("select ';' as x"), "select ';' as x")
})

test('leitor de SQL não escreve no console ao ler um join ... on true', (t) => {
  const written = (['log', 'warn', 'error'] as const).map((level) =>
    t.mock.method(console, level, () => undefined),
  )
  assert.deepEqual(inputsOf('select * from bronze.a join bronze.b on true'), [
    'bronze.a',
    'bronze.b',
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
  assert.deepEqual(readModelSql('select *\nfrom bronze.a\nwhere ('), {
    kind: 'REFUSED',
    code: 'TREATMENT_SQL_INVALID',
    detail: { position: { line: 3, column: 8 } },
  })
})

for (const sql of [
  'select 1; select 2',
  'select * from bronze.a; delete from bronze.a',
  'select * from bronze.a select * from bronze.b',
  'insert into bronze.a select 1',
  'table bronze.a',
  '(select * from bronze.a)',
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
  ['select * from sankhya__notas', 'sankhya__notas'],
  ['select * from raw.sankhya__notas', 'raw.sankhya__notas'],
  ['select * from awsdatacatalog.bronze.a', 'awsdatacatalog.bronze.a'],
  ['select * from "bronze.a"', '"bronze.a"'],
  ['select * from bronze.a union table raw.b', 'raw.b'],
  ['select * from bronze.a where k in (select k from raw.b)', 'raw.b'],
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

test('as tabelas que uma consulta nomeia: sem a camada é do Bronze, o nome que a própria consulta define não conta, e o que não se lê nomeia nenhuma', () => {
  function named(sql: string) {
    return tablesNamedIn(sql).map(({ layer, table }) => `${layer}.${table}`)
  }
  assert.deepEqual(
    named('with soma as (select * from gold.venda) select * from soma, sankhya__notas'),
    ['bronze.sankhya__notas', 'gold.venda'],
  )
  assert.deepEqual(named('select from from'), [])
})
