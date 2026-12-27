import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EXITED } from '../../../infra/aws/test-aws-scripts.ts'
import { until } from '../../../testing/test-until.ts'
import type { LifecycleEnd, LifecycleOn } from './test-lifecycle.ts'
import { KINDS } from './test-lifecycle.ts'

/** ECS's recorded stop of a round that has no task in the double (values changed, T29). */
function stopOf(run: string) {
  return EXITED === undefined ? '' : EXITED.body.replaceAll(EXITED.startedBy, run)
}

async function drained(on: LifecycleOn) {
  await until(() => on.aws.queued() === 0, 'the queue emptied')
}

async function endedAs(on: LifecycleOn, run: string, end: LifecycleEnd) {
  await until(async () => (await on.endOf(run)) !== 'OPEN', 'the round closed')
  assert.equal(await on.endOf(run), end)
}

function tasksOf(on: LifecycleOn, run: string) {
  return on.aws.tasks().filter(({ startedBy }) => startedBy === run)
}

for (const [kind, lifecycleOn] of Object.entries(KINDS)) {
  test(`${kind}: a parada da tarefa fecha pelo resultado deixado`, async (t) => {
    const on = await lifecycleOn(t)
    const run = await on.open()
    on.leave(run)
    on.aws.endTask(on.taskOf(run), 'EXITED', 0)
    await on.consume()
    await endedAs(on, run, 'COMPLETE')
    await drained(on)
  })

  test(`${kind}: a parada da tarefa sem resultado fecha perdida`, async (t) => {
    const on = await lifecycleOn(t)
    const run = await on.open()
    on.aws.endTask(on.taskOf(run), 'EXITED', 0)
    await on.consume()
    await endedAs(on, run, 'LOST')
  })

  test(`${kind}: o resultado completo de uma tarefa que saiu com erro vale como perdido`, async (t) => {
    const on = await lifecycleOn(t)
    const run = await on.open()
    on.leave(run)
    on.aws.endTask(on.taskOf(run), 'EXITED', 1)
    await on.consume()
    await endedAs(on, run, 'LOST')
  })

  test(`${kind}: o objeto que a AWS não respondeu não decide o fim: a mensagem volta e fecha pelo resultado`, async (t) => {
    const on = await lifecycleOn(t)
    const run = await on.open()
    on.leave(run)
    on.aws.silenceObjects({ gets: 3 })
    on.aws.endTask(on.taskOf(run), 'EXITED', 0)
    await on.consume()
    await endedAs(on, run, 'COMPLETE')
    await drained(on)
  })

  test(`${kind}: a partida que a AWS recusa fecha a rodada como falha de partida`, async (t) => {
    const on = await lifecycleOn(t)
    on.aws.start.script('RunTask', 'REFUSED')
    const run = await on.open()
    assert.equal(await on.endOf(run), 'START_FAILED')
    assert.deepEqual(tasksOf(on, run), [])
  })

  test(`${kind}: a partida sem resposta repete com o mesmo token e não inicia duas tarefas`, async (t) => {
    let silent = 1
    const tokens: string[] = []
    const on = await lifecycleOn(t, (real) => {
      async function lost<A extends { token: string }>(
        asked: A,
        send: () => ReturnType<typeof real.start>,
      ) {
        const answer = await send()
        tokens.push(asked.token)
        if (silent === 0) return answer
        silent -= 1
        return { kind: 'NO_ANSWER' } as const
      }
      return {
        ...real,
        start: (at, asked) => lost(asked, () => real.start(at, asked)),
        treat: (at, asked) => lost(asked, () => real.treat(at, asked)),
      }
    })
    silent = 1
    tokens.length = 0
    const run = await on.open()
    assert.deepEqual(tokens, [`${run}-1`, `${run}-1`])
    assert.equal(tasksOf(on, run).length, 1)
    assert.equal(await on.endOf(run), 'OPEN')
    assert.equal(await on.keptTask(run), on.taskOf(run))
  })

  test(`${kind}: o banco fora na hora de guardar a tarefa não a para: a rodada fecha quando ela para`, async (t) => {
    const on = await lifecycleOn(t)
    await on.refuseKeep()
    const run = await on.open()
    assert.deepEqual(
      tasksOf(on, run).map(({ stopped }) => stopped),
      [false],
    )
    assert.equal(await on.endOf(run), 'OPEN')
    assert.equal(await on.keptTask(run), null)
    assert.equal(on.lines(on.events.unrecorded).length, 1)

    on.leave(run)
    on.aws.endTask(on.taskOf(run), 'EXITED', 0)
    await on.consume()
    await endedAs(on, run, 'COMPLETE')
  })

  test(`${kind}: a rodada fechada durante a partida: a partida para a própria tarefa`, async (t) => {
    let hold: Promise<void> | undefined
    const on = await lifecycleOn(t, (real) => ({
      ...real,
      find: async () => ({ kind: 'DONE', value: null }),
      start: async (at, asked) => {
        const answer = await real.start(at, asked)
        await hold
        return answer
      },
      treat: async (at, asked) => {
        const answer = await real.treat(at, asked)
        await hold
        return answer
      },
    }))
    const released = Promise.withResolvers<void>()
    hold = released.promise
    const run = await on.opening()
    await until(() => tasksOf(on, run).length === 1, 'the task started')
    await on.stop()
    assert.equal(await on.endOf(run), 'INTERRUPTED')
    released.resolve()
    await on.idle()
    assert.deepEqual(
      tasksOf(on, run).map(({ stopped }) => stopped),
      [true],
    )
    assert.equal(on.lines(on.events.undone).length, 1)
    assert.equal(await on.keptTask(run), null)
  })

  test(`${kind}: a varredura fecha perdida a rodada cuja tarefa a AWS não conhece`, async (t) => {
    const on = await lifecycleOn(t)
    const run = await on.open()
    await on.keepTask(run, on.taskOf(run).replace(/[0-9a-f]{32}$/, 'f'.repeat(32)))
    await on.sweep()
    assert.equal(await on.endOf(run), 'LOST')
    assert.deepEqual(
      on.lines(on.events.swept).map(({ reason }) => reason),
      ['MISSING'],
    )
  })

  test(`${kind}: a varredura não fecha a rodada que guardou a tarefa enquanto a AWS respondia`, async (t) => {
    let meanwhile: (() => Promise<void>) | undefined
    const on = await lifecycleOn(t, (real) => ({
      ...real,
      async find(...asked) {
        if (meanwhile === undefined) return real.find(...asked)
        await meanwhile()
        return { kind: 'DONE', value: null }
      },
    }))
    const run = await on.open()
    const task = on.taskOf(run)
    await on.keepTask(run, null)
    meanwhile = () => on.keepTask(run, task)
    await on.sweep()
    assert.equal(await on.endOf(run), 'OPEN')
    assert.deepEqual(on.lines(on.events.swept), [])
  })

  test(`${kind}: a varredura fecha perdida a rodada aberta há mais de 48 horas`, async (t) => {
    const on = await lifecycleOn(t)
    const run = await on.open()
    await on.age(run)
    await on.sweep()
    assert.equal(await on.endOf(run), 'LOST')
    assert.deepEqual(
      on.lines(on.events.swept).map(({ reason }) => reason),
      ['STALE'],
    )
  })

  test(`${kind}: a varredura fecha pelo resultado a rodada cuja tarefa parou`, async (t) => {
    const on = await lifecycleOn(t)
    const run = await on.open()
    await on.stopConsuming()
    on.leave(run)
    on.aws.endTask(on.taskOf(run), 'EXITED', 0)
    await on.sweep()
    assert.equal(await on.endOf(run), 'COMPLETE')
    assert.deepEqual(
      on.lines(on.events.swept).map(({ reason }) => reason),
      ['STOPPED'],
    )
  })

  test(`${kind}: a parada pedida fecha interrompida a tarefa que sai sem resultado, e o resultado deixado depois do pedido vale`, async (t) => {
    const on = await lifecycleOn(t)
    const asked = await on.open()
    on.aws.lagStops(1_000)
    await on.stop()
    on.aws.endTask(on.taskOf(asked))
    await on.consume()
    await endedAs(on, asked, 'INTERRUPTED')

    const finished = await on.open()
    await on.stop()
    on.leave(finished)
    on.aws.endTask(on.taskOf(finished), 'EXITED', 0)
    await endedAs(on, finished, 'COMPLETE')
  })

  const ENDS: Readonly<
    Record<Exclude<LifecycleEnd, 'OPEN'>, (on: LifecycleOn) => Promise<string>>
  > = {
    async COMPLETE(on) {
      const run = await on.open()
      on.leave(run)
      on.aws.endTask(on.taskOf(run), 'EXITED', 0)
      return run
    },
    async LOST(on) {
      const run = await on.open()
      on.aws.endTask(on.taskOf(run), 'EXITED', 0)
      return run
    },
    async INTERRUPTED(on) {
      const run = await on.open()
      on.aws.lagStops(1_000)
      await on.stop()
      on.aws.endTask(on.taskOf(run))
      return run
    },
    async START_FAILED(on) {
      on.aws.start.script('RunTask', 'REFUSED')
      return on.open()
    },
  }

  for (const [end, ending] of Object.entries(ENDS)) {
    test(`${kind}: um fim que chega numa rodada fechada ${end} não a regrava nem a anuncia de novo`, async (t) => {
      const on = await lifecycleOn(t)
      const run = await ending(on)
      await on.consume()
      await until(async () => (await on.endOf(run)) !== 'OPEN', 'the round closed')
      await drained(on)
      const closed = await on.rowOf(run)
      const announced = on.lines(on.events.ended).filter(({ runId }) => runId === run)
      assert.equal(announced.length, 1)

      // The consumer sleeps with no round open: the next one wakes it to read the late stop.
      const next = await on.open()
      on.leave(run)
      on.aws.enqueue(stopOf(run))
      await drained(on)

      assert.deepEqual(await on.rowOf(run), closed)
      assert.equal(on.lines(on.events.ended).filter(({ runId }) => runId === run).length, 1)
      assert.equal(await on.endOf(next), 'OPEN')
    })
  }
}
