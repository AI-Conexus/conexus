import { z } from 'zod'
import type { Connector } from './definition.ts'
import { DeclarationRefused } from './refused.ts'
import type { AccountTable, ConnectorTables, TableDeclaration, TableReadFailed } from './tables.ts'
import { SourceTable, sourceOf } from './tables.ts'
import type { TableReach } from './tables-call.ts'
import { called, UNREADABLE } from './tables-call.ts'
import { assertTablesDeclared } from './tables-declared.ts'

type AccountTables = NonNullable<ConnectorTables['account']>

/** A table found in the account and the place it sits in: what a person marks, and what a run asks for again. */
export type FoundTable = AccountTable & Readonly<{ place: string }>

/** A table a run was asked to copy: its source, and the place kept when it was marked. */
export type MarkedTable = Readonly<{ source: string; place?: string | undefined }>

/** The reach with the account's tables in it, and what was found of each; `found` is absent for a connector with none of its own. */
export type AccountReach = TableReach & Readonly<{ found?: readonly FoundTable[] }>

type Places = Readonly<{ places: string[]; next: string | null }>

type Listing = Readonly<{
  kind: 'LISTED'
  tables: readonly Readonly<{ found: FoundTable; declaration: TableDeclaration }>[]
}>

const GONE_STATUS: ReadonlySet<number> = new Set([403, 404])

/**
 * The source refusing one thing of the account, not the login: a file unshared, trashed or deleted.
 * Its tables are gone from the source and the others stay; a refused login, a rate limit and a
 * source out of reach are other codes, and stop everything.
 */
export function isGone(failed: TableReadFailed): boolean {
  return failed.code === 'COPY_SOURCE_REFUSED' && GONE_STATUS.has(failed.system?.status ?? 0)
}

/** Whether the table was found in an account: its source names it by the id the connector gave it. */
export function isAccountTable({ source }: TableDeclaration): boolean {
  return source.kind === 'OPERATION' && source.id !== undefined
}

/**
 * What the connector says of a copied table: its declared one, or, for a table of the account,
 * declared again from the source and label kept when it was marked.
 */
export function copiedDeclarationOf(
  connector: Connector,
  source: string,
  label: string,
): TableDeclaration | undefined {
  const own = connector.tables?.declared.find((each) => sourceOf(each) === source)
  if (own !== undefined) return own
  const id = SourceTable.safeParse(source)
  return id.success
    ? connector.tables?.account?.declare({ id: id.data, name: label, input: {} })
    : undefined
}

/** A list of more pages than the connector declares: a source that never ends its pages. */
const ENDLESS: TableReadFailed = {
  ...UNREADABLE,
  system: {
    status: 200,
    code: 'ACCOUNT_LIST_ENDLESS',
    message: 'O sistema não termina a lista das tabelas da conta.',
  },
}

/** A table of the account that the connector cannot declare, or that takes the name or the source of another: a lake would mix the two. */
const UNDECLARED: TableReadFailed = {
  ...UNREADABLE,
  system: {
    status: 200,
    code: 'ACCOUNT_TABLE_UNDECLARED',
    message: 'O sistema tem uma tabela da conta que o conector não consegue declarar.',
  },
}

/** The tables one place has, or none when the source refuses that place alone. */
async function tablesIn(
  reach: TableReach,
  account: AccountTables,
  place: string,
): Promise<Listing | TableReadFailed> {
  const read = await called(reach, account.tables, { place })
  if (read.kind !== 'READ') return isGone(read) ? { kind: 'LISTED', tables: [] } : read
  try {
    const tables = read.value.tables.map((table) => ({
      found: { ...table, place },
      declaration: account.declare(table),
    }))
    return { kind: 'LISTED', tables }
  } catch (error) {
    if (error instanceof DeclarationRefused || error instanceof z.ZodError) return UNDECLARED
    throw error
  }
}

async function tablesOfPlaces(
  reach: TableReach,
  account: AccountTables,
  places: Iterable<string>,
): Promise<Listing | TableReadFailed> {
  const tables: Listing['tables'][number][] = []
  for (const place of places) {
    const listed = await tablesIn(reach, account, place)
    if (listed.kind === 'FAILED') return listed
    tables.push(...listed.tables)
  }
  return { kind: 'LISTED', tables }
}

/** Every table of the account: each page of its places, then each place's tables. */
async function everyTable(
  reach: TableReach,
  account: AccountTables,
): Promise<Listing | TableReadFailed> {
  const tables: Listing['tables'][number][] = []
  let after: string | null = null
  for (let pages = 0; pages === 0 || after !== null; pages++) {
    if (pages === account.pages) return ENDLESS
    const ask: Readonly<{ after?: string }> = after === null ? {} : { after }
    const page: Readonly<{ kind: 'READ'; value: Places }> | TableReadFailed = await called(
      reach,
      account.places,
      ask,
    )
    if (page.kind !== 'READ') return page
    const listed = await tablesOfPlaces(reach, account, page.value.places)
    if (listed.kind === 'FAILED') return listed
    tables.push(...listed.tables)
    after = page.value.next
  }
  return { kind: 'LISTED', tables }
}

/**
 * The marked tables of the account alone, read from the places kept with them, so a run does not
 * list the account. Null when the list must be whole: nothing is marked, or a marked table of the
 * account keeps no place.
 */
function placesOf(
  own: ConnectorTables,
  marked: readonly MarkedTable[] | undefined,
): ReadonlyMap<string, ReadonlySet<string>> | null {
  if (marked === undefined || marked.length === 0) return null
  const declared = new Set(own.declared.map(sourceOf))
  const places = new Map<string, Set<string>>()
  for (const { source, place } of marked) {
    if (declared.has(source)) continue
    if (place === undefined) return null
    places.set(place, (places.get(place) ?? new Set()).add(source))
  }
  return places
}

async function markedTables(
  reach: TableReach,
  account: AccountTables,
  places: ReadonlyMap<string, ReadonlySet<string>>,
): Promise<Listing | TableReadFailed> {
  const listed = await tablesOfPlaces(reach, account, places.keys())
  if (listed.kind === 'FAILED') return listed
  const tables = listed.tables.filter(({ found }) => places.get(found.place)?.has(found.id))
  return { kind: 'LISTED', tables }
}

/** `UNDECLARED` when the joined list is one `defineConnector` would refuse, or a table of the account reads a source another table reads too. */
function clashOf(
  reach: TableReach,
  own: ConnectorTables,
  found: readonly TableDeclaration[],
): TableReadFailed | null {
  const counts = new Map<string, number>()
  for (const table of own.declared)
    counts.set(sourceOf(table), (counts.get(sourceOf(table)) ?? 0) + 1)
  if (found.some((table) => counts.get(sourceOf(table)) !== 1)) return UNDECLARED
  try {
    assertTablesDeclared({ ...reach.connector, tables: own })
  } catch (error) {
    if (error instanceof DeclarationRefused) return UNDECLARED
    throw error
  }
  return null
}

/**
 * The reach with the account's own tables beside the declared ones: what a window lists and a run
 * copies. Each page of places, then each place's tables, as Airbyte's `HttpComponentsResolver`
 * resolves a `DynamicDeclarativeStream`; with `marked`, only the places of the marked tables. One
 * failed call stops the list, since a partial one would read as tables gone from the source; a place
 * the source refuses alone is gone (`isGone`). Past the connector's `pages` the list stops too, and
 * so does a table the connector cannot declare apart from the others (Airbyte refuses a repeated
 * dynamic stream name).
 */
export async function withAccountTables(
  reach: TableReach,
  marked?: readonly MarkedTable[],
): Promise<AccountReach | TableReadFailed> {
  const { tables } = reach.connector
  const account = tables?.account
  if (tables === undefined || account === undefined) return reach
  const places = placesOf(tables, marked)
  const listed =
    places === null ? await everyTable(reach, account) : await markedTables(reach, account, places)
  if (listed.kind === 'FAILED') return listed
  const declarations = listed.tables.map(({ declaration }) => declaration)
  const own = { ...tables, declared: [...tables.declared, ...declarations] }
  const clash = clashOf(reach, own, declarations)
  if (clash !== null) return clash
  return {
    ...reach,
    connector: { ...reach.connector, tables: own },
    found: listed.tables.map(({ found }) => found),
  }
}
