import type { CatalogTable, LakeLayer, LakeTableName, TableRef } from '@conexus/contracts'
import type { LakeContainer, ReaderAccess, ReaderWhere } from '../../infra/aws/aws.ts'
import { policyOf } from '../../infra/aws/aws.ts'
import type { Principal } from '../../modules/access/index.ts'
import type { LakeReach } from '../../platform/identity/index.ts'
import { holding, reachesTable } from '../../platform/identity/index.ts'
import type { DataDeps } from './deps.ts'

/** A listed table with its name apart, which the contract carries only inside `table`. */
export type ListedTable = CatalogTable & Readonly<{ name: LakeTableName }>

/** What the person reads of the lake: the tables, and where and how far a read goes. */
export type LakeView = Readonly<{
  tables: readonly ListedTable[]
  reading:
    | Readonly<{ kind: 'READY'; at: ReaderWhere; reach: LakeReach }>
    | Readonly<{ kind: 'NOT_READY' }>
}>

/** Only the company's Assistant reads the lake, and the Explorer reads as it does; the agents' tool comes with #1691. */
export function readsLake(principal: Principal): boolean {
  return principal.consumer === 'assistant' && principal.place.kind === 'COMPANY'
}

function listed(
  layer: LakeLayer,
  { name, label, localizedLabel }: Pick<ListedTable, 'name' | 'label' | 'localizedLabel'>,
  columns: CatalogTable['columns'],
  at: Date | null,
): ListedTable {
  const copiedAt = at?.toISOString() ?? null
  const table = `${layer}.${name}`
  return { table, area: layer, name, label, localizedLabel, columns, copiedAt }
}

/**
 * The tables of the three layers that the person's reach covers, in one transaction of the Hub's
 * database, from the same reach the read's session is made of (C26). No lake, or one of a recipe
 * the Hub does not read, is `NOT_READY`.
 */
export async function lakeViewOf(
  deps: Pick<DataDeps, 'identity' | 'lake'>,
  principal: Principal,
): Promise<LakeView> {
  if (!readsLake(principal)) return { tables: [], reading: { kind: 'NOT_READY' } }
  const { companyId, personId } = principal
  return deps.identity.readAs({ companyId, personId }, 'readCompany', async (tx, proof) => {
    const reach = await deps.identity.mayReadLake(tx, proof)
    const copied = await deps.lake.copied(tx, companyId)
    const treated = await deps.lake.treated(tx, companyId)
    const tables = [
      // A database table records its columns at its first copy; before that: unknown, never "none".
      ...copied.map(({ columns, ...table }) =>
        listed('bronze', table, columns.length === 0 ? null : [...columns], table.copiedAt),
      ),
      ...treated.map((table) => listed(table.layer, table, null, table.builtAt)),
    ]
      .filter(({ area, name }) => reachesTable(reach, area, name))
      .toSorted((a, b) => a.table.localeCompare(b.table))
    const lake = await deps.lake.lakeOf(tx, companyId)
    if (lake === null || !lake.ready || !deps.lake.readable.has(lake.template))
      return { tables, reading: { kind: 'NOT_READY' } }
    const at = { ...lake.where, lake: lake.lakeId }
    return { tables, reading: { kind: 'READY', at, reach } }
  })
}

/** What one read of the lake asks: one table, or a person's SQL with the tables the Hub's reader named in it. */
export type LakeRead =
  | Readonly<{ kind: 'TABLE'; layer: LakeLayer; name: LakeTableName }>
  | Readonly<{ kind: 'QUERY'; named: readonly TableRef[] }>

/** How the read enters the reader, or the refusal of a query whose tables do not fit one policy. */
export type ReadAccess =
  | Readonly<{ kind: 'READER'; access: ReaderAccess }>
  | Readonly<{ kind: 'QUERY_REFUSED' }>

/**
 * The part of the reach this read needs: the table asked, or the container that covers each table
 * the SQL names. A table outside the reach is left out, so the narrowed policy never holds more
 * than the reach, and a name the reader missed only refuses.
 */
function narrowed(containers: readonly LakeContainer[], read: LakeRead): LakeContainer[] {
  switch (read.kind) {
    case 'TABLE':
      return holding(containers, read.layer, read.name).length === 0
        ? []
        : [{ kind: 'TABLE', layer: read.layer, name: read.name }]
    case 'QUERY':
      return read.named.flatMap(({ layer, table }) => holding(containers, layer, table))
    default:
      return read satisfies never
  }
}

/**
 * The reader's access for one read: the role alone for an owner or an administrator, the whole
 * reach's policy when it fits STS's limit, and otherwise only the part this read needs.
 */
export function readerAccessOf(reach: LakeReach, read: LakeRead): ReadAccess {
  if (reach.kind === 'ALL') return { kind: 'READER', access: { kind: 'ALL' } }
  const whole = policyOf(reach.containers)
  const policy = whole.kind === 'FITS' ? whole : policyOf(narrowed(reach.containers, read))
  return policy.kind === 'FITS'
    ? { kind: 'READER', access: { kind: 'POLICY', text: policy.text } }
    : { kind: 'QUERY_REFUSED' }
}
