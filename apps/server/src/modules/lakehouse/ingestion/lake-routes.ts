import type { CompanyId, ConnectionId, PersonId, RunLakeCopy } from '@conexus/contracts'
import {
  getLakeTablesOfConnection,
  listLakeCopyRuns,
  refreshLakeTables,
  runLakeCopy,
  setLakeCopy,
  stopLakeCopyRun,
} from '@conexus/contracts'
import type { FastifyInstance } from 'fastify'
import type { Writer } from '../../../infra/database/database.ts'
import { memberScope } from '../../../infra/database/database.ts'
import { answering } from '../../../infra/edit/edit.ts'
import { Failure } from '../../../infra/failure.ts'
import { answer, answerAs, serve } from '../../../infra/http/http.ts'
import { refuseRemoving } from '../../connectors/index.ts'
import type { TreatedCatalog, TreatedTableFacts } from './lake-catalog.ts'
import { createLakeCatalog } from './lake-catalog.ts'
import { companyScope } from './lake-close.ts'
import type { LakeCopyDeps } from './lake-copy.ts'
import { createLakeCopy } from './lake-copy.ts'
import { lakeCopyRunsOf } from './lake-copy-runs.ts'
import type { DayRunsDeps } from './lake-day-runs.ts'
import type { TreatedNames } from './lake-folders.ts'
import { createLakeFolders } from './lake-folders.ts'
import { createLakeLeave } from './lake-leave.ts'
import { createLakeList } from './lake-list.ts'
import type { StartAnswer } from './lake-run.ts'
import { readerOf } from './lake-run-view.ts'
import { createLakeStop } from './lake-stop.ts'
import { lakeTablesOf } from './lake-view.ts'
import { serveDataRuns } from './run-log.ts'

type Asked = Readonly<{ person: PersonId; companyId: CompanyId; connectionId: ConnectionId }>

function memberOf(at: Asked) {
  return { personId: at.person, companyId: at.companyId }
}

async function admitted(deps: LakeCopyDeps, at: Asked, action: 'readConnections' | 'manageCopies') {
  const who = memberOf(at)
  if (action === 'readConnections') await deps.identity.readAs(who, action, async () => undefined)
  else await deps.identity.commandAs(who, action, async () => undefined)
  return connectionOf(deps, at)
}

/** The connection as the copy marks it, for a person already admitted. */
async function connectionOf(deps: LakeCopyDeps, at: Asked) {
  const who = memberOf(at)
  const found = await deps.source.connection(at)
  if (found.kind === 'GONE') throw new Failure('NOT_FOUND', { details: { reason: 'CONNECTION' } })
  const { connector, name, unavailable, tables, uncopyable, account } = found
  const listed = uncopyable === undefined ? {} : { uncopyable }
  const own = account === undefined ? {} : { account }
  return { scope: memberScope(who), connector, name, unavailable, tables, ...listed, ...own }
}

/** A save's answer: everything, with no open round's progress asked of AWS (card #2423). */
const SAVED_VIEW = { read: { kind: 'ALL' }, records: true, askProgress: false } as const

/** The connection's tables as the person reads them. */
async function listOf(deps: LakeCopyDeps, at: Asked) {
  const { scope, ...found } = await admitted(deps, at, 'readConnections')
  const reader = await deps.identity.readAs(memberOf(at), 'readConnections', (tx, proof) =>
    readerOf(deps.identity, tx, proof, at.connectionId),
  )
  return lakeTablesOf(deps, scope, at, found, reader)
}

/** "Atualizar lista": starts the reading and answers at once. */
function serveRefresh(app: FastifyInstance, deps: LakeCopyDeps, writerOf: (at: Asked) => Writer) {
  serve(app, refreshLakeTables, async ({ person, params }) => {
    const at = { person: person.id, ...params }
    await admitted(deps, at, 'manageCopies')
    await writerOf(at)((tx) => refuseRemoving(tx, at))
    deps.source.refresh(at)
    return answer({})
  })
}

/** Rodar agora's answer, or the refusal the start came to. */
function answeredRun(started: StartAnswer) {
  if (started.kind === 'NO_COPY') throw new Failure('NOT_FOUND', { details: { reason: 'NO_COPY' } })
  if (started.kind === 'LAKE_OUTDATED') throw new Failure('COPY_LAKE_NOT_READY')
  if (started.kind === 'REMOVING') throw new Failure('CONNECTION_REMOVING')
  return { already: started.kind === 'ALREADY_RUNNING' }
}

/**
 * The routes of a connection's lake copy: the list, its rounds, the writing of the copy, the run now
 * and its stop; and the company's runs of a day, copies and treatment. Each admits the person first
 * (the list, the rounds and the day: who reads the connections; the others: who manages copies), and a connection that is not the company's, or of a connector the kit lacks, is
 * the same not-found as a refusal (S10).
 */
export function createLakeCopies(
  deps: LakeCopyDeps &
    Pick<DayRunsDeps, 'treatment'> &
    Readonly<{
      treatedNames: TreatedNames
      treatedCatalog: TreatedCatalog
      treatedTable: TreatedTableFacts
    }>,
) {
  const copy = createLakeCopy(deps)
  const away = createLakeLeave(deps)
  const dados = createLakeList(deps)
  const stopRound = createLakeStop(deps)
  const folders = createLakeFolders(deps)
  const catalog = createLakeCatalog({ ...deps, copied: dados.tables })

  /** The write of a person's run or stop, inside the admission that holds their role (S8). */
  function writerOf(at: Asked): Writer {
    return (work) => deps.identity.commandAs(memberOf(at), 'manageCopies', (tx) => work(tx))
  }

  async function set(at: Asked, edit: Parameters<typeof copy.set>[1]) {
    // Admitted before the source is asked anything; the write itself checks again.
    const ahead = await copy.ahead(at, edit, writerOf(at))
    const { scope, ...found } = await connectionOf(deps, at)
    const done = await copy.set(at, edit, { found, ahead })
    // Who manages copies reads every table.
    const source = { ...deps.source, storedCounts: ahead.columns }
    return answering(done, () => lakeTablesOf({ ...deps, source }, scope, at, found, SAVED_VIEW))
  }

  async function run(at: Asked, ask: RunLakeCopy) {
    await admitted(deps, at, 'manageCopies')
    const writer = writerOf(at)
    // Before the copy is read: a disconnection halfway may have left it no table to run.
    await writer((tx) => refuseRemoving(tx, at))
    const scope = companyScope(at.companyId)
    const asked = [scope, at.connectionId, 'NOW', ask, writer, at.person] as const
    return answeredRun(await deps.runs.iniciarRodada(...asked))
  }

  async function stop(at: Asked) {
    await admitted(deps, at, 'manageCopies')
    const { person, ...of } = at
    return stopRound(of, person, writerOf(at))
  }

  function routes(app: FastifyInstance) {
    dados.routes(app)
    folders.routes(app)
    catalog.routes(app)
    serve(app, getLakeTablesOfConnection, async ({ person, params }) =>
      answer(await listOf(deps, { person: person.id, ...params })),
    )
    serveRefresh(app, deps, writerOf)
    serve(app, listLakeCopyRuns, async ({ person, params }) => {
      const at = { person: person.id, ...params }
      const { tables } = await admitted(deps, at, 'readConnections')
      return answer(await lakeCopyRunsOf(deps, at, tables))
    })
    serveDataRuns(app, deps)
    serve(app, setLakeCopy, async ({ person, params, edit, log }) => {
      const done = await set({ person: person.id, ...params }, edit)
      return answering(done, (view) => {
        log.info({ by: person.id, ...params, tables: view.saved.tables.length }, 'LAKE_COPY_SET')
        return answer(view)
      })
    })
    serve(app, runLakeCopy, async ({ person, params, body, log }) => {
      const started = await run({ person: person.id, ...params }, body)
      const fields = { by: person.id, ...params, ...body, already: started.already }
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
