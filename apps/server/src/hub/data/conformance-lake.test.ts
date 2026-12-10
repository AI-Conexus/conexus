import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PROBES } from '../../platform/test-aws-reads.ts'
import { lakeReadingOn } from './test-lake-world.ts'

// The thirteen ways to look at one table (EST M3), as SQL over X: a table the reader holds, one the
// lake withholds from them and one that is not there.
const SQL: Readonly<Record<string, (x: string) => string>> = {
  select: (x) => `select * from current.${x} limit 1`,
  describe: (x) => `describe current.${x}`,
  'show-columns': (x) => `show columns from current.${x}`,
  'show-create': (x) => `show create table current.${x}`,
  explain: (x) => `explain select * from current.${x}`,
  snapshots: (x) => `select * from current."${x}$snapshots"`,
  files: (x) => `select * from current."${x}$files"`,
  history: (x) => `select * from current."${x}$history"`,
  partitions: (x) => `select * from current."${x}$partitions"`,
  'information-schema': (x) => `select * from information_schema.columns where table_name = '${x}'`,
  with: (x) => `with ${x} as (select 1 a) select * from ${x}`,
  current: (x) => `select * from current.${x}`,
  qualificada: (x) => `select * from "s3tablescatalog/conexus-k3x9a0b1c2d3".tratado.${x}`,
}

const LAKE_WORDS = /k3x9a0b1c2d3|s3tablescatalog|111122223333|arn:|awsdatacatalog/

test('a leitura do lago: uma tabela retida responde como uma que não existe em cada uma das sondagens, e a que o leitor tem traz as linhas', async (t) => {
  const on = await lakeReadingOn(t)
  await on.giveCompras({ ...on.noLake, current: { kind: 'TABLES', tables: [on.parceiros] } })
  assert.equal(PROBES.length, Object.keys(SQL).length)
  for (const [name, granted, withheld, missing] of PROBES) {
    const sqlOf = SQL[name]
    assert.ok(sqlOf, name)
    async function asked(probe: typeof granted, table: string) {
      on.probe.use(probe)
      return on.ask(on.caio, { kind: 'QUERY', sql: sqlOf?.(table) ?? '' })
    }
    const [held, retained, absent] = [
      await asked(granted, 'sankhya_parceiros'),
      await asked(withheld, 'sankhya_notas'),
      await asked(missing, 'nao_existe'),
    ]
    assert.deepEqual(retained, absent, name)
    assert.equal(held.kind, 'ROWS', `${name}: ${JSON.stringify(held)}`)
    for (const answer of [retained, absent]) {
      assert.doesNotMatch(JSON.stringify(answer), LAKE_WORDS, name)
      // A name the query itself defines (`with`) never reaches the lake, so its row is the query's own.
      if (name === 'with') continue
      if (answer.kind === 'ROWS')
        assert.deepEqual(answer.rows, [], `${name}: no row of a withheld table`)
      else assert.deepEqual(answer, { kind: 'NOT_IN_CATALOG' }, name)
    }
  }
})

test('a leitura do lago: nenhuma resposta, nem a que o motor recusa, leva conta, catálogo, lago ou papel', async (t) => {
  const on = await lakeReadingOn(t)
  const refusals = ['athena-sintaxe-inicio', 'athena-escrita-execucao', 'athena-historia-execucao']
  for (const recording of refusals) {
    on.probe.use(recording.endsWith('-inicio') ? { start: recording } : { run: recording })
    const answer = await on.ask(on.ana, { kind: 'QUERY', sql: 'select 1' })
    assert.equal(answer.kind, 'QUERY_REFUSED', recording)
    assert.doesNotMatch(JSON.stringify(answer), LAKE_WORDS, recording)
  }
})
