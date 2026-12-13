import type { ConnectorTables, TableDeclaration, TableReadFailed } from './tables.ts'
import type { TableReach } from './tables-call.ts'
import { called, UNREADABLE } from './tables-call.ts'

type AccountTables = NonNullable<ConnectorTables['account']>

type Page = Readonly<{ kind: 'PAGE'; tables: readonly TableDeclaration[]; next: string | null }>

/** One page of the account's places, each place's tables declared. */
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
    tables.push(...read.value.tables.map((table) => account.declare(table)))
  }
  return { kind: 'PAGE', tables, next: listed.value.next }
}

/**
 * The reach with the account's own tables beside the declared ones: what a window lists and a run
 * copies. Each page of places, then each place's tables, as Airbyte's `HttpComponentsResolver`
 * resolves a `DynamicDeclarativeStream`; one failed call stops the list, since a partial one would
 * read as tables gone from the source. A `next` already asked never ends, so it stops the list too.
 */
export async function withAccountTables(reach: TableReach): Promise<TableReach | TableReadFailed> {
  const { tables } = reach.connector
  const account = tables?.account
  if (tables === undefined || account === undefined) return reach
  const found: TableDeclaration[] = []
  const asked = new Set<string>()
  let after: string | null = null
  do {
    const page = await pageOf(reach, account, after)
    if (page.kind === 'FAILED') return page
    found.push(...page.tables)
    if (after !== null) asked.add(after)
    after = page.next
    if (after !== null && asked.has(after)) return UNREADABLE
  } while (after !== null)
  const own = { ...tables, declared: [...tables.declared, ...found] }
  return { ...reach, connector: { ...reach.connector, tables: own } }
}
