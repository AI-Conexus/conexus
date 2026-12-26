import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  COPY_TASK_SCHEMA,
  CopyTaskResult,
  CopyTaskSpec,
  copyTaskSchema,
  PARAMETER_MAX_BYTES,
  specText,
} from './public.ts'

test('o esquema da tarefa guardado é o que o Zod gera hoje', () => {
  assert.deepEqual(JSON.parse(readFileSync(COPY_TASK_SCHEMA, 'utf8')), copyTaskSchema())
})

test('o resultado é completo, ou erro com o código', () => {
  const result = { type: 'RESULT', version: 1, runId: randomUUID(), attempt: 1, tables: [] }
  const failed = { kind: 'ERROR', table: null, system: null }
  assert.equal(CopyTaskResult.safeParse({ ...result, outcome: { kind: 'COMPLETE' } }).success, true)
  assert.equal(CopyTaskResult.safeParse({ ...result, outcome: failed }).success, false)
  const coded = { ...failed, code: 'COPY_LAKE_WRITE_FAILED' }
  assert.equal(CopyTaskResult.safeParse({ ...result, outcome: coded }).success, true)
})

test('o resultado: sem machine ainda vale, com machine só o inteiro e o que cabe', () => {
  const result = {
    ...{ type: 'RESULT', version: 1, runId: randomUUID(), attempt: 1, tables: [] },
    outcome: { kind: 'COMPLETE' },
  }
  const machine = {
    allocated: { vcpu: 1, memoryMib: 2048 },
    peak: { vcpu: 0.97, memoryMib: 771 },
    everySeconds: 5,
    samples: [[0.97, 771]],
  }
  function accepted(change: object) {
    return CopyTaskResult.safeParse({ ...result, ...change }).success
  }
  assert.equal(accepted({}), true, 'a task of the earlier image')
  assert.equal(accepted({ machine: null }), true, 'not measured')
  assert.equal(accepted({ machine }), true)
  assert.equal(accepted({ machine: { ...machine, everySeconds: 4 } }), false)
  assert.equal(accepted({ machine: { ...machine, samples: Array(361).fill([0, 0]) } }), false)
  assert.equal(accepted({ machine: { ...machine, peak: { vcpu: -1, memoryMib: 1 } } }), false)
  assert.equal(accepted({ machine: { ...machine, allocated: { vcpu: 0, memoryMib: 1 } } }), false)
})

test('o resultado: os totais são opcionais, e quando vêm trazem os três números', () => {
  const table = { name: 'sankhya__notas', read: 1, written: 1, rounded: 0, rows: 1, whole: true }
  const sent = { type: 'RESULT', version: 1, runId: randomUUID(), attempt: 1 }
  function parsed(more: object) {
    const outcome = { kind: 'COMPLETE' }
    return CopyTaskResult.safeParse({ ...sent, outcome, tables: [{ ...table, ...more }] }).success
  }
  assert.equal(parsed({}), true, 'a imagem que não conta')
  assert.equal(parsed({ totals: null }), true)
  assert.equal(parsed({ totals: { before: 1, after: 2, lake: 1 } }), true)
  assert.equal(parsed({ totals: { before: 1, after: 2 } }), false)
})

test('a especificação pede ao menos uma tabela', () => {
  const spec = {
    version: 1,
    runId: randomUUID(),
    attempt: 1,
    order: 1_800_000_000_000,
    companyId: 'Aa0Bb1Cc2Dd3Ee4Ff5Gg6Hh7Ii8Jj9Kk',
    connector: 'sankhya',
    connectionId: randomUUID(),
    account: null,
    startDate: null,
    credential: { usuario: 'inventado' },
    tables: [{ source: 'TGFCAB', name: 'sankhya__notas', whole: true }],
    lake: { bucketArn: 'arn:aws:s3tables:us-east-2:111122223333:bucket/x', region: 'us-east-2' },
    resultObject:
      's3://conexus-estado-111122223333-us-east-2/EmpresaTesteA0000000000000000001/runs/00000000-0000-4000-8000-000000000001.json',
    publish: null,
  }
  assert.equal(CopyTaskSpec.safeParse(spec).success, true)
  assert.equal(CopyTaskSpec.safeParse({ ...spec, tables: [] }).success, false)
})

test('os lugares das tabelas da conta saem da especificação que não caberia no parâmetro', () => {
  const spec = CopyTaskSpec.parse(databaseRound().spec)
  function placed(tables: number) {
    const table = { source: 'TGFCAB', name: 'google_drive__precos__tabela', whole: true }
    const place = '1PrecosInventados_planilha-000000000000001'
    return CopyTaskSpec.parse({
      ...spec,
      tables: Array.from({ length: tables }, () => ({ ...table, place })),
    })
  }
  function places(text: string) {
    const { tables } = CopyTaskSpec.parse(JSON.parse(text))
    return tables.filter((table) => table.place !== undefined).length
  }
  assert.equal(places(specText(placed(3))), 3)
  const many = placed(80)
  assert.ok(Buffer.byteLength(JSON.stringify(many)) > PARAMETER_MAX_BYTES)
  const trimmed = specText(many)
  assert.ok(Buffer.byteLength(trimmed) <= PARAMETER_MAX_BYTES, String(trimmed.length))
  assert.equal(places(trimmed), 0)
})

test('bytes refused: the size is a whole number of bytes, or null, or absent', () => {
  const table = { name: 'sankhya__notas', read: 1, written: 1, rounded: 0, rows: 1, whole: true }
  function result(bytes: unknown) {
    return {
      ...{ type: 'RESULT', version: 1, runId: randomUUID(), attempt: 1 },
      outcome: { kind: 'COMPLETE' },
      tables: [{ ...table, ...(bytes === undefined ? {} : { bytes }) }],
    }
  }
  for (const bytes of [undefined, null, 0, 6_100_000])
    assert.equal(CopyTaskResult.safeParse(result(bytes)).success, true, String(bytes))
  for (const bytes of [-1, 1.5, '12'])
    assert.equal(CopyTaskResult.safeParse(result(bytes)).success, false, String(bytes))
})

/** A database round as the Hub sends it, and a way to ask whether the contract takes a change of it. */
function databaseRound() {
  const bridge = 'ponte-00000000-0000-4000-8000-000000000001.conexus.fun'
  const login = {
    host: 'banco.example.com',
    port: '5432',
    database: 'erp',
    user: 'leitor',
    password: 'inventada',
  }
  const token = { bridge_client_id: 'id-inventado', bridge_client_secret: 'segredo-inventado' }
  const direct = { kind: 'DATABASE', dialect: 'postgresql+psycopg', reach: { kind: 'DIRECT' } }
  const bridged = { ...direct, reach: { kind: 'CLOUDFLARE', hostname: bridge } }
  const spec = {
    version: 1,
    runId: randomUUID(),
    attempt: 1,
    order: 1_800_000_000_000,
    companyId: 'Aa0Bb1Cc2Dd3Ee4Ff5Gg6Hh7Ii8Jj9Kk',
    connector: 'postgresql',
    connectionId: randomUUID(),
    account: null,
    startDate: null,
    credential: login,
    tables: [{ source: 'prova__clientes', name: 'erp__clientes', whole: true }],
    lake: { bucketArn: 'arn:aws:s3tables:us-east-2:111122223333:bucket/x', region: 'us-east-2' },
    resultObject:
      's3://conexus-estado-111122223333-us-east-2/EmpresaTesteA0000000000000000001/runs/00000000-0000-4000-8000-000000000001.json',
    publish: null,
    source: direct,
  }
  function accepted(change: object) {
    return CopyTaskSpec.safeParse({ ...spec, ...change }).success
  }
  return { login, token, direct, bridged, spec, accepted }
}

test('the credential of a database spec follows its reach', () => {
  const { login, token, bridged, accepted } = databaseRound()
  assert.equal(accepted({}), true, 'direct, port 5432')
  assert.equal(accepted({ source: undefined, credential: { usuario: 'x' } }), true, 'the kit')
  assert.equal(
    accepted({ source: bridged, credential: { ...login, port: '1433', ...token } }),
    true,
  )
  for (const [port, taken] of [
    ['65535', true],
    ['65536', false],
    ['70000', false],
    ['0', false],
  ] as const)
    assert.equal(accepted({ source: bridged, credential: { ...login, ...token, port } }), taken)
  assert.equal(accepted({ credential: { ...login, port: '3306' } }), false, 'direct leaves by 5432')
  assert.equal(accepted({ credential: { ...login, ...token } }), false, 'direct has no token')
  assert.equal(accepted({ source: bridged, credential: login }), false, 'a bridge needs its token')
  assert.equal(accepted({ credential: { ...login, extra: 'x' } }), false, 'only the known fields')
  assert.equal(accepted({ credential: { ...login, user: '' } }), false, 'a login names its user')
})

test('the reach, the dialect and the tables of a database spec follow the contract', () => {
  const { login, token, direct, bridged, accepted } = databaseRound()
  function named(hostname: string) {
    return {
      source: { ...bridged, reach: { kind: 'CLOUDFLARE', hostname } },
      credential: { ...login, ...token },
    }
  }
  assert.equal(accepted(named('ponte-x.conexus.fun')), false, 'hostname')
  for (const hostname of [`${randomUUID()}.conexus.fun`, `hub-${randomUUID()}.conexus.fun`])
    assert.equal(accepted(named(hostname)), false, hostname)
  assert.equal(accepted({ tables: [] }), false, 'a round with no table must discover')
  assert.equal(accepted({ tables: [], discover: false }), false)
  assert.equal(accepted({ tables: [], discover: true }), true)
  assert.equal(accepted({ source: { ...direct, dialect: 'mysql' } }), false, 'dialect')
})
