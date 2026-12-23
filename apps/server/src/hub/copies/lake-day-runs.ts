import type {
  CompanyId,
  DataRun,
  DataRuns,
  DayHour,
  LakeRun,
  ModelRunView,
  PersonId,
  RunView,
} from '@conexus/hub-api'
import { ConnectionId, DAY_HOURS, LakeTableId } from '@conexus/hub-api'
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { ReadTx } from '../../platform/database.ts'
import { readsTable } from '../identity/public.ts'
import type { TreatmentHooks } from './lake-close.ts'
import type { LakeCopyDeps } from './lake-copy.ts'
import { COPY_TIMEZONE } from './lake-due.ts'
import { RUN_COLUMNS, runViewOf, sumsOf } from './lake-run-view.ts'
import { lakeCopy, lakeRun, lakeTable, lakeTableRun } from './tables.ts'

export type DayRunsDeps = Pick<LakeCopyDeps, 'identity' | 'source'> &
  Readonly<{ treatment: () => Pick<TreatmentHooks, 'runsOn'> }>
type Viewer = Readonly<{ person: PersonId; companyId: CompanyId }>

type LineState = LakeRun['outcome'] | ModelRunView['status'] | RunView['state']

/** What each state of a line counts as in the strip and the filters (criterion 15); a state absent counts in neither. */
const COUNTS_AS: Readonly<Partial<Record<LineState, keyof DayHour>>> = {
  COMPLETE: 'ok',
  BUILT: 'ok',
  ERROR: 'failed',
  FAILED: 'failed',
  HELD: 'failed',
}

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
      })
      .from(lakeTable)
    const ids = copied.map((table) => LakeTableId.parse(table.id))
    const read = await deps.identity.mayReadTables(tx, proof, ids)
    const runs = await tx
      .select({ ...RUN_COLUMNS, interval: lakeCopy.interval })
      .from(lakeRun)
      .innerJoin(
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
      copied,
      runs,
      carried,
      treated: treated.filter((run) => run.models.length > 0 || manages),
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
  const sums = sumsOf(run, stored.carried, new Set(counted.map((table) => table.id)))
  return runViewOf(run, sums, { read: stored.read, copied })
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
    return [
      { kind: 'copy', connection, interval: run.interval, run: copyRunOf(stored, run, found) },
    ]
  })
}

/** The states of a run's lines: a copy's outcome, each of a treatment's tables, or the run's own when it has none. */
function statesOf(run: DataRun): LineState[] {
  if (run.kind === 'copy') return [run.run.outcome]
  if (run.models.length === 0) return [run.run.state]
  return run.models.map((model) => model.result.status)
}

function startOf(run: DataRun): string {
  return run.kind === 'copy' ? run.run.startedAt : run.startedAt
}

function hoursOf(runs: readonly DataRun[]): DayHour[] {
  const hours = Array.from({ length: DAY_HOURS }, () => ({ ok: 0, failed: 0 }))
  for (const run of runs) {
    const hour = hours[Number(HOUR.format(new Date(startOf(run))))]
    for (const state of statesOf(run)) {
      const counted = COUNTS_AS[state]
      if (hour !== undefined && counted !== undefined) hour[counted] += 1
    }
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
