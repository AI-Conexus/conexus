import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ProjectId } from '@conexus/contracts'
import { z } from 'zod'
import { EXCLUIDAS, NOTAS, PRODUTOS, wholeOf } from './test-lake-copy.ts'
import { listed, named } from './test-lake-list.ts'
import {
  closed,
  copyOn,
  inDictionary,
  LISTA,
  lastRunOf,
  marked,
  owing,
  ran,
  statesOf,
  stillOwed,
  tableOf,
  UNREACHABLE,
} from './test-lake-missing.ts'
import { lakeRunOn, publishing, queued, specOf as roundSpec, testClock } from './test-lake-run.ts'

test('a tabela que o dicionário não tem fica fora da rodada', async (t) => {
  const { on } = await copyOn(t)
  await inDictionary(on.fake, LISTA, false)
  const { connection, first } = await marked(on, [NOTAS])
  assert.deepEqual(wholeOf(on, first), { [NOTAS.name]: true })
  await closed(on, first, { applied: [NOTAS.name] })
  const [round] = await on.rows(`select outcome from copies.lake_run where id = $1`, [first])
  assert.equal(round?.outcome, 'COMPLETE')
  assert.equal(lastRunOf(await tableOf(on, connection, NOTAS.source))?.outcome, 'COMPLETE')
})

test('a tabela que a rodada não levou não está em dia', async (t) => {
  const { on } = await copyOn(t)
  await inDictionary(on.fake, LISTA, false)
  const { connection, first } = await marked(on, [NOTAS])
  await closed(on, first, { applied: [NOTAS.name] })

  const list = await tableOf(on, connection, LISTA)
  assert.deepEqual(list.dictionary, { kind: 'MISSING' })
  assert.equal(lastRunOf(list), null, 'the complete round did not carry it')
  const notas = await tableOf(on, connection, NOTAS.source)
  assert.equal(notas.dictionary.kind, 'FOUND')
  const summary = named(await listed(on), EXCLUIDAS.name)
  assert.equal(summary.lastRun, null)
  assert.equal(named(await listed(on), NOTAS.name).lastRun?.outcome, 'COMPLETE')
})

test('o dicionário que não responde não muda o estado: a encontrada vai, a que falta fica fora, a que voltou vai inteira', async (t) => {
  const { on } = await copyOn(t)
  await inDictionary(on.fake, LISTA, false)
  await inDictionary(on.fake, PRODUTOS.source, false)
  const { connection, first } = await marked(on, [NOTAS, PRODUTOS])
  await closed(on, first, { applied: [NOTAS.name] })
  await inDictionary(on.fake, PRODUTOS.source, true)
  const back = await ran(on, connection)
  await closed(on, back, { applied: [NOTAS.name], held: [PRODUTOS.name] })
  const before = { TGFCAB: null, TGFCAB_EXC: 'MISSING', TGFPRO: 'RETURNED' }
  assert.deepEqual(await statesOf(on, connection), before)

  on.fake.switches.notJson = true
  const dark = await ran(on, connection)
  assert.deepEqual(wholeOf(on, dark), { [NOTAS.name]: false, [PRODUTOS.name]: true })
  assert.deepEqual(await statesOf(on, connection), before)
  // The screen says what was last answered, with its date.
  assert.deepEqual((await tableOf(on, connection, LISTA)).dictionary, { kind: 'MISSING' })
})

test('um lote do dicionário recusado não marca as tabelas dele; a que faltou no lote respondido vira MISSING', async (t) => {
  const { on } = await copyOn(t)
  const { connection, first } = await marked(on, [NOTAS, PRODUTOS])
  await closed(on, first, { applied: [NOTAS.name, EXCLUIDAS.name, PRODUTOS.name] })
  await inDictionary(on.fake, LISTA, false)
  await inDictionary(on.fake, PRODUTOS.source, false)
  on.fake.switches.refuseDictionaryOf.add(PRODUTOS.source)

  const run = await ran(on, connection)
  assert.deepEqual(await statesOf(on, connection), {
    TGFCAB: null,
    TGFCAB_EXC: 'MISSING',
    TGFPRO: null,
  })
  assert.deepEqual(Object.keys(wholeOf(on, run)).sort(), [NOTAS.name, PRODUTOS.name])
})

test('a lista que falta não faz da rodada uma primeira carga', async (t) => {
  const { on } = await copyOn(t)
  await inDictionary(on.fake, LISTA, false)
  const { connection, first } = await marked(on, [NOTAS])
  await closed(on, first, { applied: [NOTAS.name] })

  const run = await ran(on, connection)
  const Sent = z.object({ startedBy: z.string(), overrides: z.object({ cpu: z.string() }) })
  const sent = on.aws
    .requests()
    .map((text) => Sent.parse(JSON.parse(text)))
    .find((each) => each.startedBy === run)
  assert.equal(sent?.overrides.cpu, '1024', 'the small machine')
  await closed(on, run, { end: UNREACHABLE })
  const failed = lastRunOf(await tableOf(on, connection, NOTAS.source))
  assert.ok(failed?.outcome === 'ERROR' && failed.retryAt !== null, 'a next try was set')
})

test('a tabela que volta é lida inteira, mesmo sem ter rodado nunca', async (t) => {
  const { on, ports } = await copyOn(t)
  await inDictionary(on.fake, LISTA, false)
  const { connection, first } = await marked(on, [NOTAS])
  await closed(on, first, { applied: [NOTAS.name] })
  await inDictionary(on.fake, LISTA, true)

  const back = await ran(on, connection)
  assert.deepEqual(wholeOf(on, back), { [NOTAS.name]: false, [EXCLUIDAS.name]: true })
  assert.deepEqual(ports.forgotten, [EXCLUIDAS.name])
  await closed(on, back, { applied: [NOTAS.name, EXCLUIDAS.name] })

  const next = await ran(on, connection)
  assert.deepEqual(wholeOf(on, next), { [NOTAS.name]: false, [EXCLUIDAS.name]: false })
})

test('a tabela que volta é lida inteira, mesmo a que já rodou e sumiu', async (t) => {
  const { on, ports } = await copyOn(t)
  const { connection, first } = await marked(on, [NOTAS])
  await closed(on, first, { applied: [NOTAS.name, EXCLUIDAS.name] })
  await inDictionary(on.fake, LISTA, false)
  const gone = await ran(on, connection)
  assert.deepEqual(wholeOf(on, gone), { [NOTAS.name]: false })
  await closed(on, gone, { applied: [NOTAS.name] })
  await inDictionary(on.fake, LISTA, true)

  const back = await ran(on, connection)
  assert.deepEqual(wholeOf(on, back), { [NOTAS.name]: false, [EXCLUIDAS.name]: true })
  assert.deepEqual(ports.forgotten, [EXCLUIDAS.name])
  await closed(on, back, { applied: [NOTAS.name, EXCLUIDAS.name] })

  const next = await ran(on, connection)
  assert.deepEqual(wholeOf(on, next), { [NOTAS.name]: false, [EXCLUIDAS.name]: false })
})

test('a volta que falha ainda deve a leitura inteira: o ponto de parada recusado', async (t) => {
  const { on, ports, connection } = await owing(t)
  ports.refuse.forget = true
  const failed = await ran(on, connection)
  const [round] = await on.rows(`select code from copies.lake_run where id = $1`, [failed])
  assert.equal(round?.code, 'COPY_LAKE_UNAVAILABLE')
  ports.refuse.forget = false
  await stillOwed(on, ports, connection)
})

test('a volta que falha ainda deve a leitura inteira: a tarefa recusada', async (t) => {
  const { on, ports, connection } = await owing(t)
  ports.refuse.start = true
  const failed = await ran(on, connection)
  const [round] = await on.rows(`select code from copies.lake_run where id = $1`, [failed])
  assert.equal(round?.code, 'COPY_LAKE_UNAVAILABLE')
  ports.refuse.start = false
  await stillOwed(on, ports, connection)
})

test('a volta que falha ainda deve a leitura inteira: o resultado que não aplicou a tabela', async (t) => {
  const { on, ports, connection } = await owing(t)
  const failed = await ran(on, connection)
  await closed(on, failed, { held: [EXCLUIDAS.name], end: UNREACHABLE })
  await stillOwed(on, ports, connection)
})

test('a tabela que volta e some de novo antes de ser aplicada fica fora da rodada', async (t) => {
  const { on, connection } = await owing(t)
  const back = await ran(on, connection)
  await closed(on, back, { held: [EXCLUIDAS.name], end: UNREACHABLE })
  await inDictionary(on.fake, LISTA, false)

  const gone = await ran(on, connection)
  assert.deepEqual(wholeOf(on, gone), { [NOTAS.name]: false })
  assert.equal((await statesOf(on, connection))[LISTA], 'MISSING')
})

test('sem tabela para ler, a rodada não sobe tarefa', async (t) => {
  const { on } = await copyOn(t)
  await inDictionary(on.fake, NOTAS.source, false)
  await inDictionary(on.fake, LISTA, false)
  const { connection, first } = await marked(on, [NOTAS])
  const [round] = await on.rows(`select outcome, code from copies.lake_run where id = $1`, [first])
  assert.deepEqual(round, { outcome: 'COMPLETE', code: null })
  assert.deepEqual(on.aws.parameters(), [])
  assert.deepEqual(on.aws.tasks(), [])
  assert.deepEqual(await statesOf(on, connection), { TGFCAB: 'MISSING', TGFCAB_EXC: 'MISSING' })
})

test('o app que lê a tabela que falta não derruba a rodada', async (t) => {
  const projectId = ProjectId.parse(`P${'1'.repeat(31)}`)
  const datasets = [NOTAS, EXCLUIDAS].map((table) => ({
    projectId,
    dataset: {
      alias: table.name.slice('sankhya__'.length),
      table: table.name,
      columns: ['nunota'],
    },
  }))
  const all = publishing(datasets)
  const on = await lakeRunOn(t, testClock(), async (at, tables) => {
    const found = await all(at, tables)
    return (
      found && {
        ...found,
        datasets: found.datasets.filter((d) => tables.includes(d.dataset.table)),
      }
    )
  })
  await inDictionary(
    {
      handle: (request) => fetch(new URL(new URL(request.url).pathname, on.served.origin), request),
    },
    LISTA,
    false,
  )
  const connection = await on.copied([NOTAS, EXCLUIDAS])
  const run = queued(await on.runs.iniciarRodada(on.at, connection, 'NOW'))
  await on.runs.idle()
  assert.deepEqual(
    roundSpec(on, run).tables.map((table) => table.name),
    [NOTAS.name],
  )
  const { account, region } = on.config.aws
  const key = `${on.companyId}/runs/${run}-publish.json`
  const written = on.aws.objects().get(`conexus-estado-${account}-${region}/${key}`)
  assert.ok(written !== undefined, 'the plan is in the state bucket')
  const Plan = z.object({ tables: z.array(z.object({ lake: z.string() })) })
  assert.deepEqual(
    Plan.parse(JSON.parse(written)).tables.map((table) => table.lake),
    [NOTAS.name],
  )
  await on.runs.closeLakeRun(on.at, {
    run,
    end: { kind: 'COMPLETE' },
    tables: [],
    cause: 'RESULT',
  })
  const [round] = await on.rows(`select outcome from copies.lake_run where id = $1`, [run])
  assert.equal(round?.outcome, 'COMPLETE')
})
