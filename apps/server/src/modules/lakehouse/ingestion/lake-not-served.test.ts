import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { codeOf } from '../../../platform/identity/test-library.ts'
import { SANKHYA_ONE_TABLE } from '../../connectors/test-copy-source.ts'
import type { LakeCopyOn } from './test-lake-copy.ts'
import { counts, DAILY, finished, lakeCopyOn, NOTAS, PARCEIROS, runsOf } from './test-lake-copy.ts'
import { ran } from './test-lake-missing.ts'

const REASON = {
  'pt-BR': 'Este Sankhya roda em SQL Server; a cópia lê só Oracle 12c ou mais novo.',
  en: 'This Sankhya runs on SQL Server; the copy reads only Oracle 12c or later.',
}

async function database(on: LakeCopyOn, banco: 'ORACLE' | 'ORACLE_11G' | 'SQL_SERVER') {
  const request = new Request('http://sankhya.test/__teste/banco', {
    method: 'POST',
    body: JSON.stringify({ banco }),
  })
  assert.equal((await on.fake.handle(request)).status, 200)
}

/** The copy's tables dropped in AWS, as the Hub asks for them. */
async function copyOn(t: TestContext) {
  const dropped: string[] = []
  const on = await lakeCopyOn(t, {
    tables: (real) => ({
      ...real,
      drop: async (where, lake, table) => {
        dropped.push(table.name)
        return real.drop(where, lake, table)
      },
    }),
  })
  return { on, dropped }
}

/** A copy of `NOTAS` made while the source was an Oracle it serves, both its tables loaded once: a round of it may be tried again. */
async function copiedBefore(t: TestContext) {
  const { on, dropped } = await copyOn(t)
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await finished(on, connection, [NOTAS.name, `${NOTAS.name}_excluidas`])
  await database(on, 'SQL_SERVER')
  return { on, dropped, connection }
}

test('num Sankhya em SQL Server a lista diz por quê, nos dois idiomas, e não oferece tabela', async (t) => {
  const { on } = await copyOn(t)
  const connection = await on.linked()
  await database(on, 'SQL_SERVER')
  const view = await on.readDictionary(connection)
  // A `READY` here has no cause in the answer: only the Hub's log says which call or reading failed.
  const seen = `lake ${JSON.stringify(view.lake)}; Hub log ${JSON.stringify(on.hub.lines)}`
  assert.deepEqual(view.lake, { kind: 'NOT_SERVED', reason: REASON }, seen)
  assert.deepEqual(view.tables, [])
})

test('marcar não pergunta nada à fonte: a rodada que nasce fecha COPY_SOURCE_NOT_SERVED, sem tarefa', async (t) => {
  const { on } = await copyOn(t)
  const connection = await on.linked()
  await database(on, 'SQL_SERVER')
  const saved = await on.put(connection, { tables: [NOTAS], ...DAILY })
  assert.equal(saved.statusCode, 200, saved.body)
  await on.hub.lakeRuns.idle()
  const [round] = await on.rows(`select code from copies.lake_run where connection_id = $1`, [
    connection,
  ])
  assert.equal(round?.code, 'COPY_SOURCE_NOT_SERVED')
  assert.equal(on.aws.tasks().length, 0)
})

test('lida a fonte, marcar é recusado sem tocar a AWS, mesmo com uma desmarcação no pedido', async (t) => {
  const { on, dropped, connection } = await copiedBefore(t)
  await on.readDictionary(connection)
  const before = await counts(on)
  const refused = await on.put(connection, { tables: [PARCEIROS], ...DAILY })
  assert.deepEqual([refused.statusCode, codeOf(refused)], [409, 'COPY_SOURCE_NOT_SERVED'])

  const first = await on.linked('Filial')
  await on.readDictionary(first)
  const own = { source: NOTAS.source, name: 'sankhya__filial_notas' }
  const never = await on.put(first, { tables: [own], ...DAILY })
  assert.deepEqual([never.statusCode, codeOf(never)], [409, 'COPY_SOURCE_NOT_SERVED'])
  await on.hub.lakeRuns.idle()
  assert.deepEqual(await counts(on), before)
  assert.deepEqual(dropped, [])
})

test('a cópia marcada antes fica à mostra, a rodada fecha sem nova tentativa e sem tarefa, e desmarcar tudo apaga a cópia e guarda as rodadas', async (t) => {
  const { on, dropped, connection } = await copiedBefore(t)
  const view = await on.readDictionary(connection)
  assert.equal(view.lake.kind, 'NOT_SERVED')
  assert.deepEqual(view.tables.map((table) => [table.source, table.copy.kind]).sort(), [
    ['TGFCAB', 'MARKED'],
    ['TGFCAB_EXC', 'MARKED'],
  ])

  const parameters = on.aws.parameters().length
  const tasks = on.aws.tasks().length
  const run = await ran(on, connection)
  const [round] = await on.rows(
    `select outcome, code, retry_at, failed_table, system_status from copies.lake_run where id = $1`,
    [run],
  )
  assert.deepEqual(round, {
    outcome: 'ERROR',
    code: 'COPY_SOURCE_NOT_SERVED',
    retry_at: null,
    failed_table: null,
    system_status: null,
  })
  assert.equal(on.aws.parameters().length, parameters)
  assert.equal(on.aws.tasks().length, tasks)

  const unmarked = await on.put(connection, { tables: [], ...DAILY })
  assert.equal(unmarked.statusCode, 200, unmarked.body)
  assert.deepEqual(on.viewOf(unmarked).tables, [])
  assert.deepEqual(await on.rows('select 1 from copies.lake_copy'), [])
  assert.ok((await runsOf(on, connection)).some((each) => each.id === run))
  assert.ok(dropped.includes(NOTAS.name))
})

test('sem prova do banco a lista responde como sempre', async (t) => {
  const { on } = await copyOn(t)
  const connection = await on.linked()
  on.fake.switches.refuse.add('consultar')
  const refused = await on.readDictionary(connection)
  assert.equal(refused.lake.kind, 'READY')
  assert.ok(refused.tables.length > 0)

  on.fake.switches.refuse.clear()
  on.fake.expireTokens()
  on.fake.switches.expireToken = true
  assert.equal((await on.readDictionary(connection)).lake.kind, 'READY')
})

test('num Oracle que serve, a lista pergunta o banco uma vez só, antes do dicionário', async (t) => {
  // The Hub holds the `fetch` it is born with, so the spy goes in first.
  const sent: string[] = []
  const real = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (...[input, init]: Parameters<typeof fetch>) => {
    const request = new Request(input, init)
    sent.push(await request.clone().text())
    return real(request)
  })
  const { on } = await copyOn(t)
  const connection = await on.linked()
  const before = sent.length
  assert.equal((await on.readDictionary(connection)).lake.kind, 'READY')
  const sql = sent.slice(before).filter((body) => body.includes('DbExplorerSP.executeQuery'))
  assert.match(sql[0] ?? '', /FROM DUAL OFFSET 0 ROWS/)
  assert.ok(sql.length > 1)
  for (const body of sql.slice(1)) assert.match(body, /TDDTAB/)
})

test('o prazo da leitura conta as sondas: três perguntas lentas, cada uma no prazo, ainda dizem por quê', async (t) => {
  let delayMs = 0
  const real = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (...asked: Parameters<typeof fetch>) => {
    await setTimeout(delayMs)
    return real(...asked)
  })
  const on = await lakeCopyOn(t, { catalog: SANKHYA_ONE_TABLE })
  const connection = await on.linked()
  await database(on, 'ORACLE_11G')
  // The test Hub gives a call 1 s. The login and three probes pass 2 s, what the login and the dictionary alone get.
  delayMs = 600
  assert.equal((await on.readDictionary(connection)).lake.kind, 'NOT_SERVED')
})
