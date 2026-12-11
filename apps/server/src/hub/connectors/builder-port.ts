import type { ListRead, Operation } from '@conexus/connectors'
import { connectorOf, connectorSkill, portugueseOf } from '@conexus/connectors'
import type { CompanyId, OfProject, PersonId, ProjectId, RunId } from '@conexus/hub-api'
import { CALL_DEADLINE_MS, ConnectionId } from '@conexus/hub-api'
import { and, asc, eq, inArray } from 'drizzle-orm'
import type { ReadTx } from '../../platform/database.ts'
import type { Speaker } from '../identity/public.ts'
import { shaped } from './cut.ts'
import type { OpenedConnection } from './executor.ts'
import { readOf } from './grants.ts'
import type { NoteSaved } from './notes.ts'
import { Notes, provedAndSaved } from './notes.ts'
import type { NotInRole, ReadAnswer } from './read.ts'
import { readThrough } from './read.ts'
import type { Deps } from './rows.ts'
import { usable } from './rows.ts'
import { skillTablesOf } from './skill-tables.ts'
import { mayUseNotebook, personSpeaker, visibleTo } from './speaking.ts'
import { connection, projectConnection } from './tables.ts'
import { openedIn } from './testing.ts'

/** One conversation turn reads and saves at most this many times; it protects the company's system, counted at the Hub's door, also for code mode. The Builder counts by run, the Assistant by turn. */
export const CONNECTOR_CALLS_PER_TURN = 50
export const TURNS_KEPT = 1000

export type GrantedConnection = Readonly<{
  connectionId: ConnectionId
  connector: string
  name: string
  perProject: 'one' | 'many'
  skill: Readonly<{ name: string; content: string; references: Readonly<Record<string, string>> }>
  /** Each read, and how it lists rows when it declares a list. */
  reads: readonly Readonly<{
    operation: string
    label: string
    summary: string
    list: ListShown | null
  }>[]
  /** The writes the connector declares (step 24.5): an agent's tool may be one, never a read of the Builder or the Assistant. */
  writes: readonly Readonly<{ operation: string; label: string; summary: string }>[]
  notes: readonly string[]
}>

/** How a read lists rows, as the model is told: its paging, the row's field it filters changes by, and its ceiling. */
type ListShown = Readonly<{
  paging: ListRead['paging']['kind']
  changed: string | null
  ceiling: number | null
}>
export type ShapedRead =
  | Readonly<{ kind: 'OK'; value: unknown; complete: boolean; rows: number; bytes: number }>
  | Exclude<ReadAnswer, { kind: 'OK' }>
  | Readonly<{ kind: 'NOT_GRANTED' }>
  | NotInRole
export type Spent = Readonly<{ kind: 'CALLS_SPENT' }>

type Of = Readonly<{ connectionId: ConnectionId; personId: PersonId; runId: RunId }>
type Asking = OfProject & Readonly<{ personId: PersonId }>

export type BuilderConnectors = {
  granted(ids: Asking): Promise<readonly GrantedConnection[]>
  read(
    ids: OfProject,
    a: Of & Readonly<{ operation: string; input: unknown; signal?: AbortSignal }>,
  ): Promise<ShapedRead | Spent>
  notes(ids: Asking, connectionId: ConnectionId): Promise<Notes | NotInRole | null>
  saveNote(
    ids: OfProject,
    a: Of & Readonly<{ concept: string; mapping: string; provingQuery: string }>,
  ): Promise<NoteSaved | Spent>
}

/** The call counts by key (a run, a turn), the oldest forgotten past `TURNS_KEPT`; false once a key has spent its 50. */
export function createSpending(): (key: string) => boolean {
  const spent = new Map<string, number>()
  return (key) => {
    const used = (spent.get(key) ?? 0) + 1
    if (used > CONNECTOR_CALLS_PER_TURN) return false
    spent.delete(key)
    spent.set(key, used)
    const [oldest] = spent.keys()
    if (spent.size > TURNS_KEPT && oldest !== undefined) spent.delete(oldest)
    return true
  }
}

/** The connections released to a Projeto, in any state: the one place that says which a Projeto received (C26). */
function givenTo(tx: ReadTx, projectId: ProjectId) {
  return inArray(
    connection.id,
    tx
      .select({ id: projectConnection.connectionId })
      .from(projectConnection)
      .where(eq(projectConnection.projectId, projectId)),
  )
}

/**
 * The company's usable connections in the order the model is told of them. Where the reader works in a
 * Projeto only those released to it are offered: the place decides the join, the row is one shape (C26).
 */
export function offeredIn(
  tx: ReadTx,
  ids: Readonly<{ companyId: CompanyId; projectId?: ProjectId }>,
  connectionId?: ConnectionId,
) {
  return tx
    .select({
      id: connection.id,
      connector: connection.connectorId,
      name: connection.name,
      notes: connection.notes,
    })
    .from(connection)
    .where(
      and(
        eq(connection.companyId, ids.companyId),
        usable,
        ids.projectId === undefined ? undefined : givenTo(tx, ids.projectId),
        connectionId === undefined ? undefined : eq(connection.id, connectionId),
      ),
    )
    .orderBy(asc(connection.connectorId), asc(connection.linkedAt))
}

/** The offered connections with the tables each copies to the lake, for the skill the agents read (criterion 85). */
export async function offeredWithTables(
  tx: ReadTx,
  ids: Readonly<{ companyId: CompanyId; projectId?: ProjectId }>,
  connectionId?: ConnectionId,
) {
  const rows = await offeredIn(tx, ids, connectionId)
  const tables = await skillTablesOf(tx, ids.companyId, rows)
  return rows.map((row) => ({ ...row, tables: tables.get(row.id) ?? [] }))
}

function grantedRows(deps: Deps, ids: OfProject, connectionId?: ConnectionId) {
  const scope = { kind: 'COMPANY', companyId: ids.companyId, personId: null } as const
  return deps.database.read(scope, (tx) => offeredIn(tx, ids, connectionId))
}

/** The connection opened when the Projeto may read it now; none otherwise (NOT_GRANTED to the caller). */
async function admit(deps: Deps, ids: OfProject, a: Of): Promise<OpenedConnection | undefined> {
  const [found] = await grantedRows(deps, ids, a.connectionId)
  if (found === undefined) return undefined
  const scope = { kind: 'COMPANY', companyId: ids.companyId, personId: a.personId } as const
  return deps.database.read(scope, (tx) =>
    openedIn(deps, tx, { companyId: ids.companyId, connectionId: ConnectionId.parse(found.id) }),
  )
}

/** The Builder's read as the connector's door takes it, all but the operation and its input. */
function readerOf(
  a: Readonly<{
    ids: OfProject
    personId: PersonId
    speaker: Speaker
    opened: OpenedConnection
    signal?: AbortSignal
  }>,
) {
  return {
    by: 'builder',
    ids: a.ids,
    viewer: { person: { id: a.personId }, companyId: a.ids.companyId },
    speaker: a.speaker,
    opened: a.opened,
    deadlineMs: CALL_DEADLINE_MS,
    signal: a.signal,
  } as const
}

/** What the model is told of each row; a row of a connector the kit no longer has is left out. */
function listedOf({ id, label, summary }: Operation<unknown, unknown>) {
  return { operation: id, label: portugueseOf(label), summary: portugueseOf(summary) }
}

function readOfKit(operation: Operation<unknown, unknown>) {
  const { list } = operation
  const shown =
    list === undefined
      ? null
      : {
          paging: list.paging.kind,
          changed: list.changed?.field ?? null,
          ceiling: list.paging.kind === 'OFFSET' ? list.paging.ceiling : null,
        }
  return { ...listedOf(operation), list: shown }
}

export function described(
  rows: Awaited<ReturnType<typeof offeredWithTables>>,
): GrantedConnection[] {
  return rows.flatMap((row) => {
    const connector = connectorOf(row.connector)
    if (connector === undefined) return []
    const reads = [...connector.operations, ...Object.values(connector.readDoor ?? {})]
    return [
      {
        connectionId: ConnectionId.parse(row.id),
        connector: connector.id,
        name: row.name,
        perProject: connector.perProject,
        skill: { name: `conexus-${connector.id}`, ...connectorSkill(connector, row.tables) },
        reads: reads.filter((operation) => operation.class === 'read').map(readOfKit),
        writes: (connector.writes ?? []).map(listedOf),
        notes: Object.keys(Notes.parse(row.notes)),
      },
    ]
  })
}

/** The Builder's door to the Projeto's granted connections (step 20, U3): read, notebook, and what the next turn is given. */
export function createBuilderConnectors(deps: Deps): BuilderConnectors {
  const spend = createSpending()
  return {
    async granted(ids) {
      const speaker = await personSpeaker(deps, ids.companyId, ids.personId)
      if (speaker === undefined) return []
      const scope = { kind: 'COMPANY', companyId: ids.companyId, personId: null } as const
      const rows = await deps.database.read(scope, (tx) => offeredWithTables(tx, ids))
      return visibleTo(deps, ids.companyId, speaker, described(rows))
    },

    async read(ids, a) {
      const opened = await admit(deps, ids, a)
      const operation = opened && readOf(opened.connector, a.operation)
      if (opened === undefined || !operation) {
        const reason = opened === undefined ? 'NOT_GRANTED_TO_PROJECT' : 'NOT_A_READ'
        const { connectionId } = a
        const about = { ...ids, connectionId, operation: a.operation, reason }
        deps.log.info(about, 'BUILDER_READ_REFUSED')
        return { kind: 'NOT_GRANTED' }
      }
      const speaker = await personSpeaker(deps, ids.companyId, a.personId)
      if (speaker === undefined) return { kind: 'NOT_GRANTED' }
      if (!spend(a.runId)) return { kind: 'CALLS_SPENT' }
      const answered = await readThrough(deps, {
        ...readerOf({ ids, ...a, speaker, opened }),
        operation,
        input: a.input,
      })
      return answered.kind === 'OK' ? { kind: 'OK', ...shaped(answered.value) } : answered
    },

    async notes(ids, connectionId) {
      const [row] = await grantedRows(deps, ids, connectionId)
      if (row === undefined) return null
      const speaker = await personSpeaker(deps, ids.companyId, ids.personId)
      if (speaker === undefined) return null
      const refused = await mayUseNotebook(deps, ids.companyId, speaker, {
        connectionId,
        connector: row.connector,
      })
      return refused ?? Notes.parse(row.notes)
    },

    async saveNote(ids, a) {
      const opened = await admit(deps, ids, a)
      if (opened === undefined) return { kind: 'NOT_GRANTED' }
      const speaker = await personSpeaker(deps, ids.companyId, a.personId)
      if (speaker === undefined) return { kind: 'NOT_GRANTED' }
      if (!spend(a.runId)) return { kind: 'CALLS_SPENT' }
      const read = readerOf({ ids, ...a, speaker, opened })
      return provedAndSaved(deps, { ...a, approvedBy: a.personId, read })
    },
  }
}
