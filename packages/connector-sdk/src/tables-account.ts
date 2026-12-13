import type { ConnectorTables, TableDeclaration, TableReadFailed } from './tables.ts'
import { sourceOf } from './tables.ts'
import type { TableReach } from './tables-call.ts'
import { called, UNREADABLE } from './tables-call.ts'
import { assertTablesDeclared } from './tables-declared.ts'

type AccountTables = NonNullable<ConnectorTables['account']>

type Page = Readonly<{ kind: 'PAGE'; tables: readonly TableDeclaration[]; next: string | null }>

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

/** One page of the account's places, each place's tables as the account names them. */
async function pageOf(
  reach: TableReach,
  account: AccountTables,
  after: string | null,
): Promise<Page | TableReadFailed> {
  const listed = await called(reach, account.places, after === null ? {} : { after })
  if (listed.kind !== 'READ') return listed
  const tables: TableDeclaration[] = []
  for (const place of listed.value.places) {
    const read = await called(reach, account.tables, { place })
    if (read.kind !== 'READ') return read
    try {
      tables.push(...read.value.tables.map((table) => account.declare(table)))
    } catch {
      return UNDECLARED
    }
  }
  return { kind: 'PAGE', tables, next: listed.value.next }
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
  } catch {
    return UNDECLARED
  }
  return null
}

/**
 * The reach with the account's own tables beside the declared ones: what a window lists and a run
 * copies. Each page of places, then each place's tables, as Airbyte's `HttpComponentsResolver`
 * resolves a `DynamicDeclarativeStream`; one failed call stops the list, since a partial one would
 * read as tables gone from the source. Past the connector's `pages` the list stops too, and so does
 * a table the connector cannot declare apart from the others (Airbyte refuses a repeated dynamic
 * stream name).
 */
export async function withAccountTables(reach: TableReach): Promise<TableReach | TableReadFailed> {
  const { tables } = reach.connector
  const account = tables?.account
  if (tables === undefined || account === undefined) return reach
  const found: TableDeclaration[] = []
  let after: string | null = null
  for (let pages = 0; pages === 0 || after !== null; pages++) {
    if (pages === account.pages) return ENDLESS
    const page = await pageOf(reach, account, after)
    if (page.kind === 'FAILED') return page
    found.push(...page.tables)
    after = page.next
  }
  const own = { ...tables, declared: [...tables.declared, ...found] }
  const clash = clashOf(reach, own, found)
  if (clash !== null) return clash
  return { ...reach, connector: { ...reach.connector, tables: own } }
}
