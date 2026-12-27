// Defect: a save of the lake's tables from a screen read before another person saved drops the table
// that person included, with its rows (card #2350).
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import type { ConnectionId } from '@conexus/contracts'
import { codeOf } from '../../../platform/identity/test-library.ts'
import { queued, withOwnerLock } from '../../../testing/test-database.ts'
import type { LakeCopyOn } from './test-lake-copy.ts'
import {
  counts,
  DAILY,
  EXCLUIDAS,
  finished,
  lakeCopyOn,
  NOTAS,
  PARCEIROS,
  PRODUTOS,
} from './test-lake-copy.ts'

/** A connection whose copy of `NOTAS` ran once, which both people then open. */
async function opened(t: TestContext) {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  on.viewOf(await on.put(connection, { tables: [NOTAS], ...DAILY }))
  await finished(on, connection, [NOTAS.name, EXCLUIDAS.name])
  return { on, connection }
}

async function marked(on: LakeCopyOn, connection: ConnectionId) {
  const rows = await on.rows(
    `select source_table from copies.lake_table where connection_id = $1 order by 1`,
    [connection],
  )
  return rows.map((row) => Object(row).source_table)
}

test('a outra pessoa incluiu uma tabela e a tela antiga troca só o intervalo: as duas ficam', async (t) => {
  const { on, connection } = await opened(t)
  const stale = await on.fromSaved(connection, { interval: '1h' })
  on.viewOf(await on.put(connection, { tables: [NOTAS, EXCLUIDAS, PARCEIROS] }))
  await finished(on, connection, [NOTAS.name, EXCLUIDAS.name, PARCEIROS.name])
  on.aws.seedTables('raw/sankhya__parceiros', 'bronze/sankhya__parceiros')

  const saved = on.viewOf(await on.send(connection, stale))
  assert.equal(saved.interval, '1h')
  assert.deepEqual(await marked(on, connection), ['TGFCAB', 'TGFCAB_EXC', 'TGFPAR'])
  assert.deepEqual(on.aws.tables().sort(), ['bronze/sankhya__parceiros', 'raw/sankhya__parceiros'])
})

test('duas pessoas mudam a lista a partir da mesma leitura, soltas juntas: vale só uma', async (t) => {
  const { on, connection } = await opened(t)
  const one = await on.fromSaved(connection, { tables: [NOTAS, EXCLUIDAS, PARCEIROS] })
  const two = await on.fromSaved(connection, { tables: [NOTAS, EXCLUIDAS, PRODUTOS] })

  const [first, second] = await withOwnerLock(
    on.hub.test,
    'lock table copies.lake_table in access exclusive mode',
    [],
    async (release) => {
      const saving = [on.send(connection, one), on.send(connection, two)] as const
      await queued(on.hub.test, 2)
      await release()
      return Promise.all(saving)
    },
  )
  const answers = [first, second]
  assert.deepEqual(answers.map((each) => each.statusCode).sort(), [200, 412])
  const loser = answers.find((each) => each.statusCode === 412)
  assert.ok(loser !== undefined)
  assert.equal(codeOf(loser), 'WRITE_STALE')
  const won = first.statusCode === 200 ? 'TGFPAR' : 'TGFPRO'
  assert.deepEqual(await marked(on, connection), ['TGFCAB', 'TGFCAB_EXC', won])
})

test('desmarcar tudo a partir de uma lista antiga: 412, e nada é apagado na AWS nem no banco', async (t) => {
  const { on, connection } = await opened(t)
  const stale = await on.fromSaved(connection, { tables: [] })
  on.viewOf(await on.put(connection, { tables: [NOTAS, EXCLUIDAS, PARCEIROS] }))
  await finished(on, connection, [NOTAS.name, EXCLUIDAS.name, PARCEIROS.name])
  on.aws.seedTables('raw/sankhya__notas', 'bronze/sankhya__parceiros')
  const before = await counts(on)
  const calls = on.aws.calls().length

  const refused = await on.send(connection, stale)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [412, 'WRITE_STALE'])
  assert.deepEqual(await counts(on), before)
  assert.deepEqual(on.aws.tables().sort(), ['bronze/sankhya__parceiros', 'raw/sankhya__notas'])
  assert.deepEqual(on.aws.calls().slice(calls), [], 'AWS is not called')
})

test('repetir o mesmo corpo, com a lista em outra ordem: 200, sem linha nova e sem chamada à AWS', async (t) => {
  const { on, connection } = await opened(t)
  const body = await on.fromSaved(connection, { tables: [PARCEIROS, EXCLUIDAS, NOTAS, PRODUTOS] })
  on.viewOf(await on.send(connection, body))
  // Closed, so the answer's view reads no open round's progress from AWS.
  const copied = [NOTAS.name, EXCLUIDAS.name, PARCEIROS.name, PRODUTOS.name]
  await finished(on, connection, copied)
  const before = await counts(on)
  const calls = on.aws.calls().length

  const again = { from: body.from, set: { tables: [PRODUTOS, NOTAS, PARCEIROS, EXCLUIDAS] } }
  on.viewOf(await on.send(connection, again))
  assert.deepEqual(await counts(on), before)
  assert.deepEqual(on.aws.calls().slice(calls), [])
})

test('duas conexões do mesmo sistema: a segunda grava e repete, com o nome da lista que o Hub escolheu', async (t) => {
  const { on } = await opened(t)
  const second = await on.linked('Filial')
  const notas = { source: 'TGFCAB', name: 'sankhya__filial_notas' }
  const body = await on.fromSaved(second, { tables: [notas], ...DAILY })
  on.viewOf(await on.send(second, body))
  await on.hub.lakeRuns.idle()
  const [list] = await on.rows(
    `select name from copies.lake_table where connection_id = $1 and source_table = 'TGFCAB_EXC'`,
    [second],
  )
  assert.notEqual(Object(list).name, EXCLUIDAS.name, 'the first connection holds that name')
  const before = await counts(on)

  on.viewOf(await on.send(second, body))
  assert.deepEqual(await counts(on), before)
  assert.deepEqual(await marked(on, second), ['TGFCAB', 'TGFCAB_EXC'])
})

test('tirar só a lista de excluídos, ou renomeá-la, continua recusado', async (t) => {
  const { on, connection } = await opened(t)
  const before = await counts(on)
  const alone = await on.put(connection, { tables: [NOTAS] })
  assert.deepEqual([alone.statusCode, codeOf(alone)], [400, 'REQUEST_MALFORMED'])
  const renamed = await on.put(connection, {
    tables: [NOTAS, { source: 'TGFCAB_EXC', name: 'sankhya__outra' }],
  })
  assert.deepEqual([renamed.statusCode, codeOf(renamed)], [409, 'COPY_NAME_FIXED'])
  assert.deepEqual(await counts(on), before)
})
