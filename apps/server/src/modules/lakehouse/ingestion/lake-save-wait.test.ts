import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { withOwnerLock } from '../../../testing/test-database.ts'
import { until } from '../../../testing/test-until.ts'
import {
  DAILY,
  EXCLUIDAS,
  lakeCopyOn,
  NOTAS,
  PARCEIROS,
  PRODUTOS,
  runsOf,
} from './test-lake-copy.ts'

type Ports = NonNullable<Parameters<typeof lakeCopyOn>[1]>
type CopyTasks = Parameters<NonNullable<Ports['tasks']>>[0]
type LakeTables = Parameters<NonNullable<Ports['tables']>>[0]
type LakeStacks = Parameters<NonNullable<Ports['stacks']>>[0]

// Card #2423: a save waits for AWS only for what decides it or for what the person asked done.

/** Holds calls of the doubled AWS from `hold` until `release`, keeping which were asked. */
function gate() {
  const opened = Promise.withResolvers<void>()
  const asked: string[] = []
  let holding = false
  return {
    asked,
    hold: () => {
      holding = true
    },
    release: () => {
      holding = false
      opened.resolve()
    },
    async pass(call: string): Promise<void> {
      if (!holding) return
      asked.push(call)
      await opened.promise
    },
  }
}

function answeredWithin<T>(sent: Promise<T>, ms: number) {
  return Promise.race([sent, sleep(ms, 'WAITING' as const, { ref: false })])
}

test('com uma rodada aberta, salvar outra tabela responde sem esperar a AWS dizer da tarefa dela', async (t) => {
  const held = gate()
  function tasks(real: CopyTasks): CopyTasks {
    return {
      ...real,
      state: async (...args) => {
        await held.pass('state')
        return real.state(...args)
      },
      find: async (...args) => {
        await held.pass('find')
        return real.find(...args)
      },
      progress: async (...args) => {
        await held.pass('progress')
        return real.progress(...args)
      },
    }
  }
  const on = await lakeCopyOn(t, { tasks })
  t.after(held.release)
  const connection = await on.linked()
  on.viewOf(await on.put(connection, { tables: [NOTAS, EXCLUIDAS], ...DAILY }))
  await on.hub.lakeRuns.idle()

  const body = await on.fromSaved(connection, { tables: [NOTAS, EXCLUIDAS, PARCEIROS] })
  held.hold()
  const sent = await answeredWithin(on.send(connection, body), 20_000)
  assert.notEqual(sent, 'WAITING', `the save waited for AWS: ${held.asked.join(', ')}`)
  if (sent === 'WAITING') return
  on.viewOf(sent)
  // The sweep of the open round still happens, after the answer.
  await until(() => held.asked.length > 0, 'the sweep asks of the open round')
  assert.equal(held.asked.includes('progress'), false, 'no progress is read for a save')
  held.release()
  await on.hub.lakeRuns.idle()
  assert.equal((await runsOf(on, connection)).length, 1, 'the open round still runs')
})

test('tirar uma tabela pede os descartes dela juntos, e só responde quando a AWS os confirma', async (t) => {
  const held = gate()
  function tables(real: LakeTables): LakeTables {
    return {
      ...real,
      drop: async (...args) => {
        await held.pass('drop')
        return real.drop(...args)
      },
    }
  }
  const on = await lakeCopyOn(t, { tables })
  t.after(held.release)
  const connection = await on.linked()
  on.viewOf(await on.put(connection, { tables: [NOTAS, EXCLUIDAS, PRODUTOS], ...DAILY }))
  await on.hub.lakeRuns.idle()
  await on.rows(
    `update copies.lake_run set ended_at = now(), outcome = 'COMPLETE', parameter_left = false
     where ended_at is null`,
  )

  const body = await on.fromSaved(connection, { tables: [NOTAS, EXCLUIDAS] })
  held.hold()
  const sent = on.send(connection, body)
  await until(() => held.asked.length === 3, 'three drops asked together')
  assert.equal(await answeredWithin(sent, 200), 'WAITING', 'not done before AWS confirms')
  held.release()
  on.viewOf(await sent)
  const left = await on.rows(`select 1 from copies.lake_table where source_table = $1`, [
    PRODUTOS.source,
  ])
  assert.equal(left.length, 0)
})

test('ao marcar uma tabela, a pilha do lago é perguntada enquanto o resto ainda é lido', async (t) => {
  let asked = 0
  function stacks(real: LakeStacks): LakeStacks {
    return {
      ...real,
      status: (...args) => {
        asked += 1
        return real.status(...args)
      },
    }
  }
  const on = await lakeCopyOn(t, { stacks })
  const connection = await on.linked()
  const body = await on.fromSaved(connection, { tables: [NOTAS, EXCLUIDAS], ...DAILY })
  asked = 0
  // The rounds' table held: the save's reads of the saved copy wait on it.
  const sent = await withOwnerLock(
    on.hub.test,
    'lock table copies.lake_run in access exclusive mode',
    [],
    async (release) => {
      const saving = on.send(connection, body)
      await until(() => asked === 1, 'the stack asked before the saved copy is read')
      await release()
      return saving
    },
  )
  on.viewOf(sent)
  assert.equal(asked, 1, 'asked once for the save')
})

test('a AWS recusa o descarte: o salvar responde o erro, a tabela fica por descartar, e um salvar recusado depois ainda a descarta', async (t) => {
  let refusing = false
  function tables(real: LakeTables): LakeTables {
    return {
      ...real,
      drop: async (...args) =>
        refusing ? { kind: 'REFUSED', code: 'AccessDeniedException' } : real.drop(...args),
    }
  }
  const on = await lakeCopyOn(t, { tables })
  const connection = await on.linked()
  on.viewOf(await on.put(connection, { tables: [NOTAS, EXCLUIDAS, PRODUTOS], ...DAILY }))
  await on.hub.lakeRuns.idle()
  await on.rows(
    `update copies.lake_run set ended_at = now(), outcome = 'COMPLETE', parameter_left = false
     where ended_at is null`,
  )
  async function pending() {
    const rows = await on.rows(`select 1 from copies.lake_table where unmarked_at is not null`)
    return rows.length
  }
  refusing = true
  const refused = await on.put(connection, { tables: [NOTAS, EXCLUIDAS] })
  assert.deepEqual(
    [refused.statusCode, Object(refused.json()).code, await pending()],
    [503, 'COPY_AWS_UNAVAILABLE', 1],
  )

  refusing = false
  const moved = { from: { interval: '1h' }, set: { interval: '6h' } }
  assert.equal((await on.send(connection, moved)).statusCode, 412)
  assert.equal(await pending(), 0, 'the refused save still dropped it')
})
