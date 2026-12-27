import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LakeRun } from '@conexus/contracts'
import { LakeRunId } from '@conexus/contracts'
import { DAILY, lakeCopyOn, NOTAS, PARCEIROS, runsOf as roundRows } from './test-lake-copy.ts'
import type { On } from './test-lake-list.ts'
import { listed, named, runsOf } from './test-lake-list.ts'
import { said, written } from './test-lake-progress.ts'

async function open(on: On, name: string, tables: (typeof NOTAS)[]) {
  const connection = await on.linked(name)
  assert.equal((await on.put(connection, { tables, ...DAILY })).statusCode, 200)
  await on.hub.lakeRuns.idle()
  const [row] = await roundRows(on, connection)
  assert.ok(row !== undefined, 'saving a new table opens a round')
  return { connection, run: LakeRunId.parse(row.id) }
}

function progressIn(run: LakeRun | null | undefined) {
  assert.ok(run?.outcome === 'RUNNING', run?.outcome)
  return run.progress
}

/** What Dados, the connection's page and the table's rounds each say of one table. */
async function seen(on: On, connection: string, name: string) {
  const table = named(await listed(on), name)
  const view = on.viewOf(await on.get(connection))
  const own = view.tables.find((each) => each.copy.kind === 'MARKED' && each.copy.name === name)
  assert.ok(own?.copy.kind === 'MARKED')
  const [first] = await runsOf(on, table)
  const answers = [table.lastRun, own.copy.lastRun, first].map(progressIn)
  assert.deepEqual(answers[1], answers[0])
  assert.deepEqual(answers[2], answers[0])
  return answers[0]
}

test('Dados, a página da ligação e as rodadas da tabela dizem o mesmo; a outra ligação não é tocada', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await open(on, 'Matriz', [NOTAS, PARCEIROS])
  const filial = await open(on, 'Filial', [{ source: 'TGFCAB', name: 'sankhya__filial_notas' }])
  written(on, matriz.run, [
    ['sankhya__notas', 'COPYING', 30_000],
    ['sankhya__parceiros', 'QUEUED', 0],
  ])

  assert.deepEqual(await seen(on, matriz.connection, 'sankhya__notas'), {
    state: 'COPYING',
    read: 30_000,
  })
  assert.deepEqual(await seen(on, matriz.connection, 'sankhya__parceiros'), {
    state: 'QUEUED',
    read: 0,
  })
  assert.deepEqual(await seen(on, filial.connection, 'sankhya__filial_notas'), {
    state: 'QUEUED',
    read: 0,
  })
  assert.equal(progressIn(on.viewOf(await on.get(matriz.connection)).lastRun), null)
})

test('o progresso não fecha a rodada, e o que chega depois do fim não muda nada nem é lido', async (t) => {
  const asked: string[] = []
  const on = await lakeCopyOn(t, {
    tasks: (real) => ({
      ...real,
      progress(at, run) {
        asked.push(run)
        return real.progress(at, run)
      },
    }),
  })
  const { connection, run } = await open(on, 'Matriz', [NOTAS])
  written(on, run, [['sankhya__notas', 'UPDATING', 184]])
  assert.deepEqual(await seen(on, connection, 'sankhya__notas'), { state: 'UPDATING', read: 184 })
  const [row] = await on.rows(`select ended_at from copies.lake_run where id = $1`, [run])
  assert.equal(row?.ended_at, null)

  await on.hub.lakeRuns.closeLakeRun(on.at, {
    run,
    end: { kind: 'INTERRUPTED' },
    tables: [],
    cause: 'RESULT',
    machine: null,
  })
  const closed = named(await listed(on), 'sankhya__notas').lastRun
  written(on, run, [['sankhya__notas', 'COPYING', 999]])
  asked.length = 0
  assert.deepEqual(named(await listed(on), 'sankhya__notas').lastRun, closed)
  assert.equal(closed?.outcome, 'INTERRUPTED')
  on.viewOf(await on.get(connection))
  assert.deepEqual(asked, [], 'a closed round asks AWS nothing')
})

// Card #2423: a save answers about the round it just opened, which the Hub is still starting.
test('uma rodada que o Hub ainda começa não pergunta à AWS; uma tarefa sem ARN guardado é lida', async (t) => {
  const asked: string[] = []
  const gate = Promise.withResolvers<void>()
  const on = await lakeCopyOn(t, {
    tasks: (real) => ({
      ...real,
      async putRun(at, run) {
        await gate.promise
        return real.putRun(at, run)
      },
      progress(at, run) {
        asked.push(run)
        return real.progress(at, run)
      },
    }),
  })
  const connection = await on.linked('Matriz')
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  assert.deepEqual(await seen(on, connection, 'sankhya__notas'), { state: 'QUEUED', read: 0 })
  assert.deepEqual(asked, [])

  gate.resolve()
  await on.hub.lakeRuns.idle()
  const [row] = await roundRows(on, connection)
  const run = LakeRunId.parse(row?.id)
  await on.rows(`update copies.lake_run set task_arn = null where id = $1`, [run])
  written(on, run, [['sankhya__notas', 'COPYING', 7]])
  assert.deepEqual(await seen(on, connection, 'sankhya__notas'), { state: 'COPYING', read: 7 })
})

test('sem objeto a tabela espera por 5 minutos e depois não se sabe', async (t) => {
  const on = await lakeCopyOn(t)
  const { connection, run } = await open(on, 'Matriz', [NOTAS])
  // The table's rounds count from the copy's creation, so the copy ages with its round.
  await on.rows(`update copies.lake_copy set created_at = now() - interval '1 day'`)
  async function aged(minutes: string) {
    await on.rows(`update copies.lake_run set started_at = now() - $2::interval where id = $1`, [
      run,
      minutes,
    ])
    return seen(on, connection, 'sankhya__notas')
  }
  assert.deepEqual(await aged('4 minutes 30 seconds'), { state: 'QUEUED', read: 0 })
  assert.equal(await aged('5 minutes 30 seconds'), null)
})

test('a AWS muda, ou um objeto fora do contrato: não se sabe, e as telas respondem', async (t) => {
  const on = await lakeCopyOn(t)
  const { connection, run } = await open(on, 'Matriz', [NOTAS])
  written(on, run, [['sankhya__notas', 'COPYING', 10]])

  on.aws.silenceObjects({ gets: 100 })
  assert.equal(await seen(on, connection, 'sankhya__notas'), null)
  on.aws.silenceObjects({ gets: 0 })

  for (const text of [
    '{"tables": [',
    '{"tables": [{"name": "sankhya__notas", "state": "DONE"}]}',
  ]) {
    said(on, run, text)
    assert.equal(await seen(on, connection, 'sankhya__notas'), null)
  }
})
