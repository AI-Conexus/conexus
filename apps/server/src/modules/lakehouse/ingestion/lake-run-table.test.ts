import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SourceTableId } from '@conexus/contracts'
import { completed, lakeRunOn, queued, runsWith, specOf } from './test-lake-run.ts'

const NOTAS = { source: 'TGFCAB', name: 'sankhya__notas' }
const PARCEIROS = { source: 'TGFPAR', name: 'sankhya__parceiros' }

test('ler de novo uma tabela: só ela vai inteira e só o lugar dela é esquecido; a tabela que a cópia não marca não muda nada', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([
    { ...NOTAS, done: true },
    { ...PARCEIROS, done: true },
  ])
  const forgotten: string[] = []
  const runs = runsWith(t, on, {
    tables: {
      ...on.ports.tables,
      forget: async (where, of, table) => {
        forgotten.push(table)
        return on.ports.tables.forget(where, of, table)
      },
    },
  })
  async function sent(wholeTable: string) {
    const ask = { whole: false, wholeTable: SourceTableId.parse(wholeTable) }
    const run = queued(await runs.iniciarRodada(on.at, connection, 'NOW', ask))
    await runs.idle()
    const { tables } = specOf(on, run)
    const [round] = await on.rows(`select retryable from copies.lake_run where id = $1`, [run])
    await completed({ runs, at: on.at }, run)
    return { tables: tables.map(({ name, whole }) => [name, whole]), round }
  }

  const asked = await sent('TGFPAR')
  assert.deepEqual(asked.tables, [
    ['sankhya__notas', false],
    ['sankhya__parceiros', true],
  ])
  assert.deepEqual(forgotten, ['sankhya__parceiros'])
  assert.deepEqual(asked.round, { retryable: false }, 'a retry would not read it whole')

  const unmarked = await sent('TGFITE')
  assert.deepEqual(unmarked.tables, [
    ['sankhya__notas', false],
    ['sankhya__parceiros', false],
  ])
  assert.deepEqual(forgotten, ['sankhya__parceiros'])
})
