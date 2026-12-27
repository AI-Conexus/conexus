import {
  approveTreatmentVersion,
  getMovedLakeTable,
  getTableMoveReach,
  getTreatmentModel,
  listTableReaders,
  listTreatedTableRuns,
  listTreatedTables,
  moveLakeTable,
  proposeTreatment,
  proposeTreatmentVersion,
  runTreatmentNow,
  stopTreatmentRun,
} from '@conexus/contracts'
import type { FastifyInstance } from 'fastify'
import type { ReadTx, Writer } from '../../../infra/database/database.ts'
import { answering } from '../../../infra/edit/edit.ts'
import { Failure } from '../../../infra/failure.ts'
import { answer, answerAs, serve } from '../../../infra/http/http.ts'
import { serveMember } from '../../../platform/identity/index.ts'
import { companyScope } from '../ingestion/index.ts'
import { businessModelOf } from './business-models.ts'
import { treatedTableRunsOf, treatedTablesOf } from './models.ts'
import { movedTableOf } from './moved-table.ts'
import type { MoveDeps } from './table-move.ts'
import { listReaders, moveTable, previewMove } from './table-move.ts'
import type { TreatmentRuns } from './treatment-run.ts'
import type { TreatmentStopDeps } from './treatment-stop.ts'
import { stopTreatment } from './treatment-stop.ts'
import type { Asked, VersionDeps } from './versions.ts'
import { addVersion, approveVersion, createModel, whoOf } from './versions.ts'

export type TreatmentRouteDeps = VersionDeps &
  MoveDeps &
  Omit<TreatmentStopDeps, 'runs'> &
  Readonly<{ runs: Pick<TreatmentRuns, 'now' | 'close'> }>

function readAs<T>(deps: TreatmentRouteDeps, at: Asked, work: (tx: ReadTx) => Promise<T>) {
  return deps.identity.readAs(whoOf(at), 'readTreatment', (tx) => work(tx))
}

/** The write of a person's run or stop, inside the admission that holds their role (S8). */
function writerOf(deps: TreatmentRouteDeps, at: Asked): Writer {
  return (work) => deps.identity.commandAs(whoOf(at), 'approveTreatment', (tx) => work(tx))
}

async function runNow(deps: TreatmentRouteDeps, at: Asked) {
  await writerOf(deps, at)(async () => undefined)
  const opened = await deps.runs.now(
    ...([companyScope(at.companyId), writerOf(deps, at), at.person] as const),
  )
  switch (opened.kind) {
    case 'OPENED':
      return { run: opened.run }
    case 'ALREADY_RUNNING':
    case 'COALESCED':
      throw new Failure('ALREADY_RUNNING')
    case 'LAKE_OUTDATED':
      throw new Failure('LAKE_NOT_READY')
    case 'WAITING_COPY':
      throw new Failure('TREATMENT_WAITING_COPY')
    case 'NOTHING_TO_TREAT':
      throw new Failure('NOTHING_TO_TREAT')
    default: {
      const exhaustive: never = opened
      return exhaustive
    }
  }
}

async function stopNow(deps: TreatmentRouteDeps, at: Asked) {
  return stopTreatment(deps, companyScope(at.companyId), at.person, writerOf(deps, at))
}

export function registerTreatmentRoutes(app: FastifyInstance, deps: TreatmentRouteDeps): void {
  serve(app, listTreatedTables, async ({ person, params }) => {
    const at = { person: person.id, companyId: params.companyId }
    return answer(await readAs(deps, at, (tx) => treatedTablesOf(deps, tx, at.companyId)))
  })
  serve(app, listTreatedTableRuns, async ({ person, params }) => {
    const { companyId, ...ref } = params
    const at = { person: person.id, companyId }
    return answer(await readAs(deps, at, (tx) => treatedTableRunsOf(deps, tx, companyId, ref)))
  })
  serve(app, getMovedLakeTable, async ({ person, params }) => {
    const at = { person: person.id, ...params }
    return answer({ name: await readAs(deps, at, (tx) => movedTableOf(deps, tx, at)) })
  })
  serve(app, getTreatmentModel, async ({ person, params }) => {
    const at = { person: person.id, companyId: params.companyId }
    return answer(await readAs(deps, at, (tx) => businessModelOf(tx, params.modelId)))
  })
  serve(app, proposeTreatment, async ({ person, params, body, log }) => {
    const proposed = await createModel(deps, { person: person.id, ...params }, body)
    const fields = { by: person.id, ...params, modelId: proposed.id, number: 1 }
    log.info(fields, 'TREATMENT_PROPOSED')
    return answer(proposed)
  })
  serve(app, proposeTreatmentVersion, async ({ person, params, body, seen, log }) => {
    const added = await addVersion(deps, { person: person.id, ...params }, body, seen)
    log.info({ by: person.id, ...params, number: added.answer.number }, 'TREATMENT_PROPOSED')
    return answering(added, answer)
  })
  serve(app, approveTreatmentVersion, async ({ person, params, seen, log }) => {
    const { number, ...of } = params
    const approved = await approveVersion(deps, { person: person.id, ...of }, number, seen)
    log.info({ by: person.id, ...params }, 'TREATMENT_APPROVED')
    return answering(approved, answer)
  })
  serve(app, listTableReaders, async ({ person, params }) =>
    answer(await listReaders(deps, { person: person.id, ...params })),
  )
  serveMember(app, deps.identity, getTableMoveReach, async ({ door, params, query }) => {
    const at = { person: door.who.personId, ...params }
    return answer(await previewMove(deps, door.write, at, query.folder ?? null))
  })
  serve(app, moveLakeTable, async ({ person, params, body, seen, log }) => {
    const moved = await moveTable(deps, { person: person.id, ...params }, body, seen)
    const { name, rewritten } = moved.answer
    const fields = { by: person.id, ...params, to: name, rewritten: rewritten.length }
    log.info(fields, 'LAKE_TABLE_MOVED')
    return answering(moved, answer)
  })
  serve(app, runTreatmentNow, async ({ person, params, log }) => {
    const opened = await runNow(deps, { person: person.id, ...params })
    log.info({ by: person.id, ...params, runId: opened.run }, 'TREATMENT_RUN_ASKED')
    return answer(opened)
  })
  serve(app, stopTreatmentRun, async ({ person, params }) => {
    const asked = await stopNow(deps, { person: person.id, ...params })
    return asked.stopping ? answer(asked) : answerAs(stopTreatmentRun, 200, asked)
  })
}
