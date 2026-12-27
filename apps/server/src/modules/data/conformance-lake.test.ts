import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PROBES } from '../../infra/aws/test-aws-reads.ts'
import { lakeReadingOn } from './test-lake-world.ts'

// The thirteen ways to look at one table (EST M3), as SQL over X: a table the reader holds, one
// outside their access and one that is not there.
const SQL: Readonly<Record<string, (x: string) => string>> = {
  select: (x) => `select * from bronze.${x} limit 1`,
  describe: (x) => `describe bronze.${x}`,
  'show-columns': (x) => `show columns from bronze.${x}`,
  'show-create': (x) => `show create table bronze.${x}`,
  explain: (x) => `explain select * from bronze.${x}`,
  snapshots: (x) => `select * from bronze."${x}$snapshots"`,
  files: (x) => `select * from bronze."${x}$files"`,
  history: (x) => `select * from bronze."${x}$history"`,
  partitions: (x) => `select * from bronze."${x}$partitions"`,
  'information-schema': (x) => `select * from information_schema.columns where table_name = '${x}'`,
  with: (x) => `with ${x} as (select 1 a) select * from ${x}`,
  current: (x) => `select * from bronze.${x}`,
  qualificada: (x) => `select * from "s3tablescatalog/conexus-k3x9a0b1c2d3".silver.${x}`,
}

const LAKE_WORDS = /k3x9a0b1c2d3|s3tablescatalog|111122223333|arn:|awsdatacatalog/

test('a leitura do lago: em cada uma das sondagens, a tabela fora do acesso não devolve linha nem coluna, e a que o leitor tem traz as linhas', async (t) => {
  const on = await lakeReadingOn(t)
  await on.giveCompras({ ...on.noLake, bronze: { kind: 'TABLES', tables: [on.parceiros] } })
  assert.equal(PROBES.length, Object.keys(SQL).length)
  for (const [name, granted, withheld, missing] of PROBES) {
    const sqlOf = SQL[name]
    assert.ok(sqlOf, name)
    async function asked(probe: typeof granted, table: string) {
      on.probe.use(probe)
      return on.ask(on.caio, { kind: 'QUERY', sql: sqlOf?.(table) ?? '' })
    }
    const held = await asked(granted, 'sankhya__parceiros')
    assert.equal(held.kind, 'ROWS', `${name}: ${JSON.stringify(held)}`)
    for (const answer of [
      await asked(withheld, 'sankhya__notas'),
      await asked(missing, 'nao_existe'),
    ]) {
      assert.doesNotMatch(JSON.stringify(answer), LAKE_WORDS, name)
      // A name the query itself defines (`with`) never reaches the lake, so its row is the query's own.
      if (name === 'with') continue
      if (answer.kind === 'ROWS') assert.deepEqual(answer.rows, [], `${name}: no row`)
      else assert.deepEqual(answer, { kind: 'NOT_IN_CATALOG' }, name)
    }
  }
})

test('a leitura do lago: nenhuma resposta, nem a que o motor recusa, leva linha, coluna, conta, catálogo, lago ou papel', async (t) => {
  const on = await lakeReadingOn(t)
  const refusals = ['athena-sintaxe-inicio', 'athena-escrita-execucao', 'athena-historia-execucao']
  for (const recording of refusals) {
    on.probe.use(recording.endsWith('-inicio') ? { start: recording } : { run: recording })
    const answer = await on.ask(on.ana, { kind: 'QUERY', sql: 'select 1' })
    assert.deepEqual(Object.keys(answer).sort(), ['kind', 'message'], recording)
    assert.equal(answer.kind, 'QUERY_REFUSED', recording)
    assert.doesNotMatch(JSON.stringify(answer), LAKE_WORDS, recording)
  }
})
