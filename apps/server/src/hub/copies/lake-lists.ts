import type { CompanyId, ConnectionId, ConnectorId } from '@conexus/contracts'
import { ConnectionId as ConnectionIdSchema } from '@conexus/contracts'
import type { Database } from '../../infra/database/database.ts'
import { transactionLock } from '../../infra/database/database.ts'
import type { CopySource, CopyTable } from '../../modules/connectors/index.ts'
import { isRemoving } from '../../modules/connectors/index.ts'
import { companyScope } from './lake-close.ts'
import type { Added } from './lake-copy-rows.ts'
import { addHubLists, copyLock } from './lake-copy-rows.ts'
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
        unmarkedAt: lakeTable.unmarkedAt,
      })
      .from(lakeTable)
    const here = all.filter((row) => row.connection === connectionId)
    const marked = new Set(here.filter((row) => row.unmarkedAt === null).map((row) => row.source))
    // A row still to be dropped holds its source and name: no list is added over it.
    const held = new Set(here.map((row) => row.source))
    const names = new Set(all.map((row) => row.name.toLowerCase()))
    const add = listsFor(deps.source, found, { marking: marked, held, names })
    await addHubLists(tx, { companyId, connectionId }, add)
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
