// What a save of a connection's copy would mark and unmark, decided before anything is written.
import type { ConnectorId, LakeCopyState, LakeFullRead, LakeInterval } from '@conexus/contracts'
import type { Sent } from '../../infra/edit/edit.ts'
import { Failure } from '../../infra/failure.ts'
import type { CopySource, CopyTable } from '../../modules/connectors/index.ts'
import type { Added } from './lake-copy-rows.ts'
import type { Plan, Row } from './lake-copy-write.ts'
import { COPY_TIMEZONE } from './lake-due.ts'
import { listsFor } from './lake-lists.ts'

const TODAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: COPY_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export function todayOf(now: Date): string {
  return TODAY.format(now)
}

/** What the copy of a connection holds before a save: its tables and the names others took. */
type Standing = Readonly<{ tables: readonly Row[]; taken: ReadonlySet<string> }>

/** The connection a copy is written for: its connector, name and the tables the kit declares for it. */
export type Declared = Readonly<{
  connector: ConnectorId
  name: string
  tables: readonly CopyTable[]
  /** A database's only. */
  uncopyable?: readonly string[]
  /** The account has tables of its own, listed by asking the source before a new one is marked. */
  account?: true
}>
/** What a save writes of the copy, with every part chosen. */
export type Wanted = Readonly<{
  tables: readonly Readonly<{ source: string; name: string }>[]
  interval: LakeInterval
  startDate: string | null
  fullRead: LakeFullRead
}>
function tableOf(
  rule: Pick<CopySource, 'nameIsValid'>,
  found: Declared,
  declared: ReadonlyMap<string, CopyTable>,
  marked: ReadonlyMap<string, Row>,
  sources: Set<string>,
  { source, name }: Wanted['tables'][number],
): Added | undefined {
  // A table already marked stays one, even when the kit no longer declares it.
  const own = marked.get(source)
  const declaration = declared.get(source)
  if (own === undefined && declaration === undefined) throw new Failure('COPY_TABLE_NOT_DECLARED')
  if (sources.has(source))
    throw new Failure('REQUEST_MALFORMED', { details: { reason: 'DUPLICATE' } })
  sources.add(source)
  if (!rule.nameIsValid(found.connector, name)) throw new Failure('COPY_NAME_INVALID')
  if (own !== undefined && own.name !== name) throw new Failure('COPY_NAME_FIXED')
  return own === undefined && declaration !== undefined ? { declaration, source, name } : undefined
}

function claim(names: Set<string>, name: string): void {
  if (names.has(name.toLowerCase())) throw new Failure('COPY_NAME_TAKEN')
  names.add(name.toLowerCase())
}

/**
 * A removal list goes with its table: marked with it, and out of the lake with it.
 */
function paired(
  rule: Pick<CopySource, 'suggestedName'>,
  state: Standing,
  found: Declared,
  asked: Readonly<{ add: readonly Added[]; sources: ReadonlySet<string> }>,
): Pick<Plan, 'add' | 'remove'> {
  const marked = new Set(state.tables.map((row) => row.source))
  const leaving = new Set([...marked].filter((source) => !asked.sources.has(source)))
  const lists = found.tables.filter((table) => table.removesFrom !== null)
  const orphaned = new Set(
    lists.filter((list) => leaving.has(list.removesFrom ?? '')).map((list) => list.source),
  )
  const add = asked.add.filter((table) => !orphaned.has(table.source))
  const names = new Set([...state.taken, ...state.tables.map((row) => row.name.toLowerCase())])
  for (const { name } of add) names.add(name.toLowerCase())
  const marking = new Set(add.map((table) => table.source))
  const held = new Set([...marked, ...asked.sources])
  return {
    add: [...add, ...listsFor(rule, found, { marking, held, names })],
    remove: state.tables.filter((row) => leaving.has(row.source) || orphaned.has(row.source)),
  }
}

export function planOf(
  rule: Pick<CopySource, 'nameIsValid' | 'suggestedName'>,
  state: Standing,
  found: Declared,
  body: Wanted,
  today: string,
): Plan {
  if (body.startDate !== null && body.startDate > today)
    throw new Failure('COPY_START_DATE_INVALID')
  const declared = new Map(found.tables.map((table) => [table.source, table]))
  const marked = new Map(state.tables.map((row) => [row.source, row]))
  const sources = new Set<string>()
  const names = new Set<string>()
  const add: Added[] = []
  for (const entry of body.tables) {
    const added = tableOf(rule, found, declared, marked, sources, entry)
    if (added !== undefined) add.push(added)
    claim(names, entry.name)
  }
  for (const { name } of add)
    if (state.taken.has(name.toLowerCase())) throw new Failure('COPY_NAME_TAKEN')
  const plan = paired(rule, state, found, { add, sources })
  const { interval, startDate, fullRead } = body
  return { ...plan, interval, startDate, fullRead }
}

/**
 * A marked list taken out while its table stays is refused, for what the source removes would then
 * stay in the lake. Read from what was sent: the compared form leaves the list out.
 */
export function refuseListAlone(
  lists: ReadonlyMap<string, string>,
  { from, set }: Sent<LakeCopyState>,
): void {
  const seen = new Set<string>(from.tables?.map(({ source }) => source))
  const wanted = new Set<string>(set.tables?.map(({ source }) => source))
  for (const source of seen) {
    const table = lists.get(source)
    if (table === undefined || !seen.has(table) || !wanted.has(table) || wanted.has(source))
      continue
    throw new Failure('REQUEST_MALFORMED', { details: { reason: 'LIST_OF_MARKED_TABLE' } })
  }
}

/** The marked tables a save keeps: the wanted ones and each marked list whose table stays. */
export function withMarkedLists(
  lists: ReadonlyMap<string, string>,
  marked: readonly Row[],
  wanted: LakeCopyState['tables'],
): Wanted['tables'] {
  const kept = new Set(wanted.map(({ source }) => source))
  const held = marked.filter(({ source }) => !kept.has(source) && kept.has(lists.get(source) ?? ''))
  return [...wanted, ...held.map(({ source, name }) => ({ source, name }))]
}
