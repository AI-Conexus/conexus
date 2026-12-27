import type { Dataset, Manifest } from '@conexus/app-contract'
import type { CompanyId, LakeTableId, MigrationCause, PersonId } from '@conexus/contracts'
import type { ReadTx } from '../../infra/database/database.ts'
import type { IdentityPorts } from '../../platform/identity/index.ts'
import { readsTable, speakerOf } from '../../platform/identity/index.ts'
import type { DataSet } from './data-set.ts'
import { dataSetOf } from './data-set.ts'

type Refused = Readonly<{
  kind: 'REFUSED'
  failure: 'APP_DATA_CHANGED' | 'APP_DATA_NOT_FOUND' | 'NOT_IN_ROLE'
  cause: Extract<MigrationCause, { kind: 'data' }>
}>

type Lake = readonly Readonly<{
  id: LakeTableId
  name: string
  columns: readonly Readonly<{ name: string }>[]
}>[]

type Read = Readonly<{ table: string; id: LakeTableId }>

/** The company's lake tables as their copies marked them, in the lake's spelling (copies). */
export type LakeTablesOf = (tx: ReadTx) => Promise<Lake>

/** The lake tables a version's data reads, as the lake marks them; a name it no longer marks is left out. */
export function tablesReadBy<T extends Readonly<{ name: string }>>(
  lake: readonly T[],
  version: Manifest,
): T[] {
  const names = (version.data ?? []).map(({ table }) => table)
  return lake.filter(({ name }) => names.includes(name))
}

type DataCheckDeps = Readonly<{
  identity: Pick<IdentityPorts, 'mayReadTables'>
  lakeTablesOf: LakeTablesOf
}>

function refused(failure: Refused['failure'], table: string, column?: string): Refused {
  const named = column === undefined ? { table } : { table, column }
  return { kind: 'REFUSED', failure, cause: { kind: 'data', ...named } }
}

/**
 * The lake table each dataset reads, or the first table or column the datasets read that the
 * company's lake does not have.
 */
function found(
  lake: Lake,
  datasets: readonly Dataset[],
): Refused | Readonly<{ kind: 'FOUND'; tables: Read[] }> {
  const tables: Read[] = []
  for (const { table, columns, window } of datasets) {
    const marked = lake.find((each) => each.name === table)
    if (marked === undefined) return refused('APP_DATA_NOT_FOUND', table)
    const wanted = window === undefined ? columns : [...columns, window.column]
    const column = wanted.find((name) => !marked.columns.some((each) => each.name === name))
    if (column !== undefined) return refused('APP_DATA_NOT_FOUND', table, column)
    tables.push({ table, id: marked.id })
  }
  return { kind: 'FOUND', tables }
}

/**
 * Whether a version may be the Prévia's or the published one beside the other: its data has a union
 * with the other's, the lake has what it reads, and who sends or publishes it reads each table. It
 * reads the Hub's database alone (data D22).
 */
export async function checkData(
  tx: ReadTx,
  deps: DataCheckDeps,
  input: { companyId: CompanyId; by: PersonId; version: Manifest; other: Manifest | null },
): Promise<Readonly<{ kind: 'SET'; set: DataSet }> | Refused> {
  const merged = dataSetOf(input.version, input.other)
  if (merged.kind === 'CHANGED') return refused('APP_DATA_CHANGED', merged.alias)
  const datasets = input.version.data ?? []
  if (datasets.length === 0) return merged
  const read = found(await deps.lakeTablesOf(tx), datasets)
  if (read.kind === 'REFUSED') return read
  const speaker = await speakerOf(tx, input.companyId, input.by)
  const reach =
    speaker === undefined
      ? undefined
      : await deps.identity.mayReadTables(
          tx,
          { companyId: input.companyId, personId: speaker.personId, role: speaker.role },
          read.tables.map(({ id }) => id),
        )
  const unread = read.tables.find(({ id }) => reach === undefined || !readsTable(reach, id))
  return unread === undefined ? merged : refused('NOT_IN_ROLE', unread.table)
}
