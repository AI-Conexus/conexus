import type { CompanyId, ConnectionId, PersonId } from '@conexus/hub-api'
import {
  getLakeTablesOfConnection,
  LakeTableId,
  listLakeCopyRuns,
  runLakeCopy,
  setLakeCopy,
  stopLakeCopyRun,
} from '@conexus/hub-api'
import { eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import type { ReadTx, Writer } from '../../platform/database.ts'
import { memberScope } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { answer, answerAs, serve } from '../../platform/http.ts'
import { companyScope } from './lake-close.ts'
import type { LakeCopyDeps } from './lake-copy.ts'
import { createLakeCopy } from './lake-copy.ts'
import { lakeCopyRunsOf } from './lake-copy-runs.ts'
import { createLakeLeave } from './lake-leave.ts'
import { createLakeList } from './lake-list.ts'
import { createLakeStop } from './lake-stop.ts'
import { lakeTablesOf } from './lake-view.ts'
import { lakeTable } from './tables.ts'

type Asked = Readonly<{ person: PersonId; companyId: CompanyId; connectionId: ConnectionId }>

function memberOf(at: Asked) {
  return { personId: at.person, companyId: at.companyId }
}

async function admitted(deps: LakeCopyDeps, at: Asked, action: 'readConnections' | 'manageCopies') {
  const who = memberOf(at)
  if (action === 'readConnections') await deps.identity.readAs(who, action, async () => undefined)
  else await deps.identity.commandAs(who, action, async () => undefined)
  const found = await deps.source.connection(at)
  if (found.kind === 'GONE') throw new Failure('NOT_FOUND', { details: { reason: 'CONNECTION' } })
  const { connector, name, unavailable, tables } = found
  return { scope: memberScope(who), connector, name, unavailable, tables }
}

/** The names of the connection's copied tables the person reads; none to filter for who reads every table. */
async function readableNames(
  deps: LakeCopyDeps,
  tx: ReadTx,
  reader: Parameters<LakeCopyDeps['identity']['mayReadTables']>[1],
  connectionId: ConnectionId,
): Promise<ReadonlySet<string> | undefined> {
  const copied = await tx
    .select({ id: lakeTable.id, name: lakeTable.name })
    .from(lakeTable)
    .where(eq(lakeTable.connectionId, connectionId))
  const read = await deps.identity.mayReadTables(
    tx,
    reader,
    copied.map((row) => LakeTableId.parse(row.id)),
  )
  if (read.kind === 'ALL') return undefined
  return new Set(
    copied.filter((row) => read.tables.has(LakeTableId.parse(row.id))).map((row) => row.name),
  )
}

/** The connection's tables; to whom does not read every table, only the copied ones they read. */
async function listOf(deps: LakeCopyDeps, at: Asked) {
  const { scope, ...found } = await admitted(deps, at, 'readConnections')
  const view = await lakeTablesOf(deps, scope, at, found)
  const readable = await deps.identity.readAs(memberOf(at), 'readConnections', (tx, proof) =>
    readableNames(deps, tx, proof, at.connectionId),
  )
  if (readable === undefined) return view
  const tables = view.tables.filter(
    (table) => table.copy.kind === 'MARKED' && readable.has(table.copy.name),
  )
  return { ...view, tables }
}

/**
 * The routes of a connection's lake copy: the list, its rounds, the writing of the copy, the run now
 * and its stop. Each admits the person first (the list and the rounds: who reads the connections;
 * the others: who manages copies), and a connection that is not the company's, or of a connector the kit lacks, is
 * the same not-found as a refusal (S10).
 */
export function createLakeCopies(deps: LakeCopyDeps) {
  const copy = createLakeCopy(deps)
  const away = createLakeLeave(deps)
  const dados = createLakeList(deps)
  const stopRound = createLakeStop(deps)

  /** The write of a person's run or stop, inside the admission that holds their role (S8). */
  function writerOf(at: Asked): Writer {
    return (work) => deps.identity.commandAs(memberOf(at), 'manageCopies', (tx) => work(tx))
  }

  async function set(at: Asked, body: Parameters<typeof copy.set>[1]) {
    const { scope, ...found } = await admitted(deps, at, 'manageCopies')
    await copy.set(at, body, found)
    return lakeTablesOf(deps, scope, at, found)
  }

  async function run(at: Asked, whole: boolean) {
    await admitted(deps, at, 'manageCopies')
    const scope = companyScope(at.companyId)
    const started = await deps.runs.iniciarRodada(
      scope,
      at.connectionId,
      'NOW',
      whole,
      writerOf(at),
    )
    if (started.kind === 'NO_COPY')
      throw new Failure('NOT_FOUND', { details: { reason: 'NO_COPY' } })
    return { already: started.kind === 'ALREADY_RUNNING' }
  }

  async function stop(at: Asked) {
    await admitted(deps, at, 'manageCopies')
    const { person, ...of } = at
    return stopRound(of, person, writerOf(at))
  }

  function routes(app: FastifyInstance) {
    dados.routes(app)
    serve(app, getLakeTablesOfConnection, async ({ person, params }) =>
      answer(await listOf(deps, { person: person.id, ...params })),
    )
    serve(app, listLakeCopyRuns, async ({ person, params }) => {
      const at = { person: person.id, ...params }
      const { tables } = await admitted(deps, at, 'readConnections')
      return answer(await lakeCopyRunsOf(deps, at, tables))
    })
    serve(app, setLakeCopy, async ({ person, params, body, log }) => {
      const view = await set({ person: person.id, ...params }, body)
      log.info({ by: person.id, ...params, tables: body.tables.length }, 'LAKE_COPY_SET')
      return answer(view)
    })
    serve(app, runLakeCopy, async ({ person, params, body, log }) => {
      const started = await run({ person: person.id, ...params }, body.whole)
      const fields = { by: person.id, ...params, whole: body.whole, already: started.already }
      log.info(fields, 'LAKE_COPY_RUN_ASKED')
      return started.already ? answerAs(runLakeCopy, 200, started) : answer(started)
    })
    serve(app, stopLakeCopyRun, async ({ person, params }) => {
      const asked = await stop({ person: person.id, ...params })
      return asked.stopping ? answer(asked) : answerAs(stopLakeCopyRun, 200, asked)
    })
  }

  return Object.freeze({
    list: (at: Asked) => listOf(deps, at),
    set,
    run,
    tables: dados.tables,
    runsOf: dados.runsOf,
    routes,
    ...away,
  })
}
