import type {
  CompanyId,
  DataRun,
  DataRuns,
  DataTreatmentRun,
  DayHour,
  LakeRunId,
  PersonId,
  TreatmentRunId,
} from '@conexus/hub-api'
import { ConnectionId, countedAs, DAY_HOURS, LakeTableId } from '@conexus/hub-api'
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { ReadTx } from '../../platform/database.ts'
import { personNameColumn, readsRecords, readsTable, requesterOf } from '../identity/public.ts'
import type { TreatmentHooks } from './lake-close.ts'
import type { LakeCopyDeps } from './lake-copy.ts'
import { COPY_TIMEZONE } from './lake-due.ts'
import { RUN_COLUMNS, ranSinceMarked, runViewOf, sumsOf } from './lake-run-view.ts'
import { lakeCopy, lakeRun, lakeTable, lakeTableRun, stillMarked } from './tables.ts'

export type DayRunsDeps = Pick<LakeCopyDeps, 'identity' | 'source'> &
  Readonly<{ treatment: () => Pick<TreatmentHooks, 'runsOn' | 'taskOf'> }>
type Viewer = Readonly<{ person: PersonId; companyId: CompanyId }>

const HOUR = new Intl.DateTimeFormat('en-US', {
  timeZone: COPY_TIMEZONE,
  hour: 'numeric',
  hourCycle: 'h23',
})

const Bounds = z.object({ from: z.coerce.date(), to: z.coerce.date() })

/** The day's first instant and the next day's, in the copies' zone, by the database's own zone rules. */
async function boundsOf(tx: ReadTx, day: string): Promise<readonly [Date, Date]> {
  const found = await tx.execute(sql`
    select (${day}::date::timestamp at time zone ${COPY_TIMEZONE}) as "from",
           ((${day}::date + 1)::timestamp at time zone ${COPY_TIMEZONE}) as "to"`)
  const { from, to } = Bounds.parse(found.rows[0])
  return [from, to]
}

/** A treatment run without who asked for it or stopped it (security S49). */
function withoutPeople(treated: DataTreatmentRun): DataTreatmentRun {
  const run = treated.run.state === 'STOPPED' ? { ...treated.run, stoppedBy: null } : treated.run
  return { ...treated, requestedBy: null, run }
}

function storedOf(deps: DayRunsDeps, viewer: Viewer, day: string) {
  const who = { personId: viewer.person, companyId: viewer.companyId }
  return deps.identity.readAs(who, 'readConnections', async (tx, proof) => {
    const between = await boundsOf(tx, day)
    const copied = await tx
      .select({
        id: lakeTable.id,
        connectionId: lakeTable.connectionId,
        source: lakeTable.sourceTable,
        name: lakeTable.name,
        markedAt: lakeTable.markedAt,
      })
      .from(lakeTable)
      .where(stillMarked)
    const ids = copied.map((table) => LakeTableId.parse(table.id))
    const read = await deps.identity.mayReadTables(tx, proof, ids)
    const runs = await tx
      .select({
        ...RUN_COLUMNS,
        interval: lakeCopy.interval,
        requestedByName: personNameColumn(lakeRun.requestedBy),
      })
      .from(lakeRun)
      // A round outlives the copy its last unmarked table took.
      .leftJoin(
        lakeCopy,
        and(
          eq(lakeCopy.companyId, lakeRun.companyId),
          eq(lakeCopy.connectionId, lakeRun.connectionId),
        ),
      )
      .where(
        and(
          eq(lakeRun.discovery, false),
          gte(lakeRun.startedAt, between[0]),
          lt(lakeRun.startedAt, between[1]),
        ),
      )
      .orderBy(desc(lakeRun.startedAt))
    const carried =
      runs.length === 0
        ? []
        : await tx
            .select()
            .from(lakeTableRun)
            .where(
              inArray(
                lakeTableRun.runId,
                runs.map((run) => run.id),
              ),
            )
    const reach = await deps.identity.mayReadLake(tx, proof)
    const treated = await deps.treatment().runsOn(tx, viewer.companyId, between, reach)
    // A treatment run that reached no table yet goes only to who manages the copies (founder, 2026-12-13).
    const manages = proof.may('manageCopies')
    return {
      read,
      records: readsRecords(proof),
      copied,
      runs,
      carried,
      treated: treated
        .filter((run) => run.models.length > 0 || manages)
        .map((run) => (readsRecords(proof) ? run : withoutPeople(run))),
    }
  })
}

type Stored = Awaited<ReturnType<typeof storedOf>>
type Found = Extract<Awaited<ReturnType<DayRunsDeps['source']['connection']>>, { kind: 'FOUND' }>

/** The connections the viewer sees a copy of: an owner or an administrator every one, anyone else one whose table they read. */
function seenConnections(stored: Stored) {
  if (stored.read.kind === 'ALL') return new Set(stored.runs.map((run) => run.connectionId))
  const seen = stored.copied.filter((table) => readsTable(stored.read, LakeTableId.parse(table.id)))
  return new Set(seen.map((table) => table.connectionId))
}

function copyRunOf(stored: Stored, run: Stored['runs'][number], found: Found) {
  const copied = stored.copied.filter((table) => table.connectionId === run.connectionId)
  const counted = copied.filter(
    (table) =>
      readsTable(stored.read, LakeTableId.parse(table.id)) &&
      found.tables.some((declared) => declared.source === table.source),
  )
  const ids = new Set(counted.map((table) => table.id))
  // What a table no longer marked brought stays counted for whoever reads the whole lake.
  if (stored.read.kind === 'ALL') {
    const marked = new Set(copied.map((table) => table.id))
    for (const row of stored.carried) if (!marked.has(row.tableId)) ids.add(row.tableId)
  }
  const sums = sumsOf(run, stored.carried, ids)
  return runViewOf(run, sums, { read: stored.read, records: stored.records, copied })
}

async function copiesOf(deps: DayRunsDeps, viewer: Viewer, stored: Stored): Promise<DataRun[]> {
  const seen = seenConnections(stored)
  const runs = stored.runs.filter((run) => seen.has(run.connectionId))
  const connections = new Map<string, Found | null>()
  for (const connectionId of new Set(runs.map((run) => run.connectionId))) {
    const at = { companyId: viewer.companyId, connectionId: ConnectionId.parse(connectionId) }
    const found = await deps.source.connection(at)
    connections.set(connectionId, found.kind === 'FOUND' ? found : null)
  }
  return runs.flatMap((run): DataRun[] => {
    const found = connections.get(run.connectionId)
    if (!found) return []
    const id = ConnectionId.parse(run.connectionId)
    const connection = { id, name: found.name, connector: found.connector }
    const requestedBy = stored.records ? requesterOf(run.requestedBy, run.requestedByName) : null
    const view = copyRunOf(stored, run, found)
    return [{ kind: 'copy', connection, interval: run.interval, requestedBy, run: view }]
  })
}

function startOf(run: DataRun): string {
  return run.kind === 'copy' ? run.run.startedAt : run.startedAt
}

function hoursOf(runs: readonly DataRun[]): DayHour[] {
  const hours = Array.from({ length: DAY_HOURS }, () => ({ ok: 0, failed: 0 }))
  for (const run of runs) {
    const hour = hours[Number(HOUR.format(new Date(startOf(run))))]
    const counted = countedAs(run)
    if (hour !== undefined && counted !== null) hour[counted] += 1
  }
  return hours
}

/**
 * The company's copies and treatment runs that started on `day`, Brasília, newest first, as the
 * viewer reads them: a copy of a connection whose tables they read, with only those tables'
 * counts, and a treatment run with only the tables their reach covers.
 */
export async function lakeDayRunsOf(
  deps: DayRunsDeps,
  viewer: Viewer,
  day: string,
): Promise<DataRuns> {
  const stored = await storedOf(deps, viewer, day)
  const runs = [...(await copiesOf(deps, viewer, stored)), ...stored.treated].toSorted((a, b) =>
    startOf(b).localeCompare(startOf(a)),
  )
  return { day, runs, hours: hoursOf(runs) }
}

/**
 * One run of a day as the viewer reads it, with the names a line about it may say: every name for
 * who reads the whole lake, else the tables of the run that the viewer reads. Null when the day's
 * list does not show the run.
 */
export async function runAsSeen(
  deps: DayRunsDeps,
  viewer: Viewer,
  asked: Readonly<{ day: string; kind: DataRun['kind']; runId: LakeRunId | TreatmentRunId }>,
) {
  const stored = await storedOf(deps, viewer, asked.day)
  const runs = [...(await copiesOf(deps, viewer, stored)), ...stored.treated]
  const run = runs.find((seen) => idOf(seen) === asked.runId && seen.kind === asked.kind)
  if (run === undefined) return null
  if (stored.read.kind === 'ALL') return { run, names: null }
  const names =
    run.kind === 'copy'
      ? stored.copied
          .filter((table) => table.connectionId === run.connection.id)
          // An older table's run says nothing about the one that took its name.
          .filter(
            (table) =>
              ranSinceMarked(seenAt(run.run), table) ||
              stored.carried.some((row) => row.runId === run.run.id && row.tableId === table.id),
          )
          .filter((table) => readsTable(stored.read, LakeTableId.parse(table.id)))
          .map((table) => table.name)
      : run.models.flatMap((model) => [
          `${model.layer}__${model.name}`,
          `${model.layer}.${model.name}`,
        ])
  return { run, names: new Set(names) }
}

function seenAt(run: Extract<DataRun, { kind: 'copy' }>['run']) {
  return { endedAt: run.outcome === 'RUNNING' ? null : new Date(run.endedAt) }
}

function idOf(run: DataRun) {
  return run.kind === 'copy' ? run.run.id : run.id
}
