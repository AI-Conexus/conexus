import type { CompanyId, ConnectionId, ConnectorId } from '@conexus/hub-api'
import { ConnectionId as ConnectionIdSchema } from '@conexus/hub-api'
import type { Database } from '../../platform/database.ts'
import { transactionLock } from '../../platform/database.ts'
import type { CopySource, CopyTable } from '../connectors/public.ts'
import { isRemoving } from '../connectors/public.ts'
import { companyScope } from './lake-close.ts'
import type { Added } from './lake-copy-rows.ts'
import { addRows, copyLock } from './lake-copy-rows.ts'
import { lakeCopy, lakeTable } from './tables.ts'

type Connected = Readonly<{
  connector: ConnectorId
  name: string
  tables: readonly CopyTable[]
}>

/**
 * The removal lists that come with the tables of `marking`: each one not yet in `held`, under the
 * kit's suggested name. Without its list, what the source removes stays in the lake in silence.
 */
export function listsFor(
  rule: Pick<CopySource, 'suggestedName'>,
  found: Connected,
  marks: Readonly<{
    marking: ReadonlySet<string>
    held: ReadonlySet<string>
    /** The company's lake names, lower case. */
    names: ReadonlySet<string>
  }>,
): Added[] {
  const names = new Set(marks.names)
  const add: Added[] = []
  for (const list of found.tables) {
    const { source, removesFrom } = list
    if (removesFrom === null || !marks.marking.has(removesFrom) || marks.held.has(source)) continue
    const name = rule.suggestedName({
      connector: found.connector,
      table: list,
      connectionName: found.name,
      taken: (each) => names.has(each.toLowerCase()),
    })
    names.add(name.toLowerCase())
    add.push({ declaration: list, source, name })
  }
  return add
}

type Deps = Readonly<{ database: Database; source: CopySource }>

async function fillCopy(deps: Deps, companyId: CompanyId, connectionId: ConnectionId) {
  const found = await deps.source.connection({ companyId, connectionId })
  if (found.kind !== 'FOUND') return
  await deps.database.command(companyScope(companyId), async (tx) => {
    await transactionLock(tx, copyLock(connectionId))
    if (await isRemoving(tx, { companyId, connectionId })) return
    const all = await tx
      .select({
        source: lakeTable.sourceTable,
        name: lakeTable.name,
        connection: lakeTable.connectionId,
      })
      .from(lakeTable)
    const marked = new Set(
      all.filter((row) => row.connection === connectionId).map((row) => row.source),
    )
    const names = new Set(all.map((row) => row.name.toLowerCase()))
    const add = listsFor(deps.source, found, { marking: marked, held: marked, names })
    // Their columns come with the next round, which reads the dictionary.
    // No person marked a list: the Hub added it, at its own clock.
    await addRows(tx, { companyId, connectionId }, add, new Map(), { at: new Date(), by: null })
  })
}

/**
 * At the Hub's start: the copies made before a removal list was declared get it, one transaction per
 * copy. It writes only what is missing, so a repeat and a second Hub add nothing.
 */
export async function fillLists(deps: Deps, companyId: CompanyId): Promise<void> {
  const copies = await deps.database.read(companyScope(companyId), (tx) =>
    tx.select({ connection: lakeCopy.connectionId }).from(lakeCopy),
  )
  for (const { connection } of copies)
    await fillCopy(deps, companyId, ConnectionIdSchema.parse(connection))
}
