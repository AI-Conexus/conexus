import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  ModelName,
  TREAT_TASK_SCHEMA,
  TreatTaskResult,
  TreatTaskSpec,
  treatTaskSchema,
} from './public.ts'

test('o esquema guardado da tarefa que trata é o que o Zod gera hoje', () => {
  assert.deepEqual(JSON.parse(readFileSync(TREAT_TASK_SCHEMA, 'utf8')), treatTaskSchema())
})

const MODEL = {
  name: 'silver__sankhya__notas',
  layer: 'silver',
  table: 'sankhya__notas',
  sql: 'select nunota from "bronze"."sankhya__notas"',
  after: [],
}

function specWith(model: object) {
  return {
    version: 1,
    runId: randomUUID(),
    attempt: 1,
    companyId: 'EmpresaTesteA0000000000000000001',
    lake: { bucketArn: 'arn:aws:s3tables:us-east-2:111122223333:bucket/x', region: 'us-east-2' },
    resultObject:
      's3://conexus-estado-111122223333-us-east-2/EmpresaTesteA0000000000000000001/runs/00000000-0000-4000-8000-000000000001.json',
    models: [{ ...MODEL, ...model }],
    select: [MODEL.name],
  }
}

test('um modelo com duas pastas vai e volta: a camada acaba no primeiro __, e o resto é a tabela', () => {
  const table = 'sankhya__vendas__pedidos'
  const name = `silver__${table}`
  const model = { name, table, layer: 'silver' }
  const parsed = TreatTaskSpec.parse({ ...specWith(model), select: [name] })
  const [layer, ...rest] = (parsed.models[0]?.name ?? '').split('__')
  assert.deepEqual([layer, rest.join('__')], ['silver', table])
  for (const refused of ['silver__a__b__c__d', 'silver___pedidos', 'bronze__pedidos'])
    assert.equal(ModelName.safeParse(refused).success, false, refused)
})

test('o SQL com um template do dbt é recusado, e o esquema gerado leva a recusa como pattern', () => {
  assert.equal(TreatTaskSpec.safeParse(specWith({})).success, true)
  const plain = 'select {1} as chave, \'}}\' as fim, 10 % 3 as resto -- #\nfrom "bronze"."x"'
  assert.equal(TreatTaskSpec.safeParse(specWith({ sql: plain })).success, true)
  const templates = ['{{ env_var("X") }}', '{% set x = 1 %}', '{# nota #}']
  const pattern = JSON.parse(readFileSync(TREAT_TASK_SCHEMA, 'utf8')).spec.properties.models.items
    .properties.sql.pattern
  for (const template of templates) {
    const sql = `select 1\nfrom t ${template}`
    assert.equal(TreatTaskSpec.safeParse(specWith({ sql })).success, false, template)
    assert.equal(new RegExp(pattern).test(sql), false, template)
  }
  assert.equal(new RegExp(pattern).test(plain), true)
})

test('recusa a especificação com um nome em select ou after fora de models, ou um nome repetido', () => {
  const spec = specWith({})
  const [model] = spec.models
  const outside = 'silver__que_nao_veio'
  const refused: [string, object][] = [
    ['select', { select: [MODEL.name, outside] }],
    ['models', { models: [{ ...model, after: [outside] }] }],
    ['models', { models: [model, model] }],
  ]
  for (const [field, change] of refused) {
    const parsed = TreatTaskSpec.safeParse({ ...spec, ...change })
    assert.deepEqual(
      parsed.error?.issues.map((issue) => issue.path),
      [[field]],
    )
  }
  const reader = { ...model, name: 'gold__notas', layer: 'gold', after: [MODEL.name] }
  assert.equal(TreatTaskSpec.safeParse({ ...spec, models: [reader, model] }).success, true)
})

const MATCH = {
  id: 'conferencia',
  level: 'BLOCK',
  kind: 'MATCH',
  measure: { kind: 'SUM', column: 'vlrnota' },
  control: 'select sum(vlrnota) from "bronze"."sankhya__notas"',
}

test('o controle da conferência com um template do dbt é recusado, e o esquema leva a recusa', () => {
  assert.equal(TreatTaskSpec.safeParse(specWith({ tests: [MATCH] })).success, true)
  const control = JSON.parse(readFileSync(TREAT_TASK_SCHEMA, 'utf8')).spec.properties.models.items
    .properties.tests.items.oneOf
  const pattern = control.find((each: { properties: object }) => 'control' in each.properties)
    .properties.control.pattern
  for (const template of ['{{ env_var("X") }}', '{% set x = 1 %}', '{# nota #}']) {
    const refused = { ...MATCH, control: `select 1 ${template}` }
    assert.equal(TreatTaskSpec.safeParse(specWith({ tests: [refused] })).success, false, template)
    assert.equal(new RegExp(pattern).test(refused.control), false, template)
  }
})

test('um valor aceito que o dbt leria como template ou chamada é recusado', () => {
  const accepted = { id: 'tipo', level: 'WARN', kind: 'ACCEPTED_VALUES', column: 'tipmov' }
  const plain = { ...accepted, values: ['V', "O'Brien", 'var', '{x}', ''] }
  assert.equal(TreatTaskSpec.safeParse(specWith({ tests: [plain] })).success, true)
  for (const value of ['{{ 1 }}', '{% if %}', ' env_var("X")', "ref('t')", 'var( "y" )']) {
    const refused = { ...accepted, values: ['V', value] }
    assert.equal(TreatTaskSpec.safeParse(specWith({ tests: [refused] })).success, false, value)
  }
})

test('um nome lido fica dentro do SQL, nomeia um modelo de after, e não cobre outro', () => {
  const parent = { ...MODEL, name: 'silver__parceiros', table: 'parceiros' }
  const sql = 'select a.x from "silver"."parceiros" a join silver.parceiros b on a.x = b.x'
  function spanOf(name: string) {
    const start = sql.indexOf(name)
    return { start, end: start + name.length, model: parent.name }
  }
  const first = spanOf('"silver"."parceiros"')
  const second = spanOf('silver.parceiros')
  const reader = { ...MODEL, name: 'gold__notas', layer: 'gold', sql, after: [parent.name] }
  function specOf(reads: object[]) {
    return { ...specWith({}), models: [{ ...reader, reads }, parent], select: [reader.name] }
  }
  assert.equal(TreatTaskSpec.safeParse(specOf([first, second])).success, true)
  const refused = [
    [{ ...second, end: sql.length + 1 }],
    [{ ...first, model: 'silver__fora' }],
    [first, { ...first, start: first.start + 5 }],
    [{ ...first, start: first.end }],
  ]
  for (const reads of refused) {
    assert.equal(TreatTaskSpec.safeParse(specOf(reads)).success, false, JSON.stringify(reads))
  }
})

test('o resultado leva as linhas de quem gravou, o tipo e a linha de quem falhou, e nenhuma frase', () => {
  const result = {
    ...{ type: 'TREAT_RESULT', version: 1, runId: randomUUID(), attempt: 1 },
    outcome: { kind: 'COMPLETE' },
  }
  const name = MODEL.name
  const passed = { id: 'chave', outcome: 'PASS' }
  const failed = { id: 'conferencia', outcome: 'FAIL', failures: 1 }
  const ends = [
    { name, status: 'BUILT', rows: 0, tests: [] },
    { name, status: 'BUILT', rows: 0, tests: [passed, { id: 'tipo', outcome: 'ERROR' }] },
    { name, status: 'HELD', tests: [passed, failed] },
    { name, status: 'FAILED', failure: 'COLUMN_NOT_FOUND', line: null },
    { name, status: 'FAILED', failure: 'TREAT_SWAP_FAILED', line: null },
    { name, status: 'SKIPPED' },
  ]
  assert.equal(TreatTaskResult.safeParse({ ...result, models: ends }).success, true)
  const refused = [
    { name, status: 'BUILT', rows: 0 },
    { name, status: 'HELD', tests: [] },
    { name, status: 'HELD', tests: [{ ...failed, failures: 0 }] },
    { name, status: 'HELD', tests: [{ id: 'conferencia', outcome: 'FAIL' }] },
    { name, status: 'FAILED', failure: "Column 'x' cannot be resolved", line: 1 },
    { name, status: 'FAILED', failure: 'COLUMN_NOT_FOUND' },
  ]
  for (const end of refused) {
    assert.equal(TreatTaskResult.safeParse({ ...result, models: [end] }).success, false)
  }
  const unexplained = { ...result, models: [], outcome: { kind: 'ERROR' } }
  assert.equal(TreatTaskResult.safeParse(unexplained).success, false)
})

function companyClause(company: string) {
  return `context.iam.principalTags.hasTag("conexus-empresa") && context.iam.principalTags.getTag("conexus-empresa") == "${company}"`
}

test('as marcas de um modelo são, exatamente, as condições de um leitor da empresa da rodada', () => {
  const company = 'EmpresaTesteA0000000000000000001'
  const mine = companyClause(company)
  const tags = 'context.iam.principalTags'
  const team = `${mine} && ${tags}.hasTag("conexus-g-Compras0000000000000000000001")`
  const person = `${mine} && ${tags}.hasTag("conexus-leitor") && ${tags}.getTag("conexus-leitor") == "Pessoa000000000000000000000001"`
  assert.equal(TreatTaskSpec.safeParse(specWith({ marks: [mine, team, person] })).success, true)
  assert.equal(TreatTaskSpec.safeParse(specWith({})).success, true, 'marks default to none')
  const other = companyClause('EmpresaTesteB0000000000000000002')
  const managers = `${mine} && ${tags}.hasTag("conexus-gestor")`
  const refused = [
    [other],
    [mine, `${other} && ${mine}`],
    [`${mine}x`],
    ['true'],
    [managers],
    [`${mine} && x || true`],
    [`${mine} || true`],
    [`${team} || true`],
    [`${person} || true`],
    [`${team}" || true || ("`],
  ]
  for (const marks of refused) {
    assert.equal(TreatTaskSpec.safeParse(specWith({ marks })).success, false, marks.join(' | '))
  }
})
