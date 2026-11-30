import type { Dataset, Manifest } from '@conexus/app-contract'
import type {
  CompanyId,
  ConnectionId,
  ConnectorId,
  MigrationCause,
  PersonId,
} from '@conexus/hub-api'
import { OperationId } from '@conexus/hub-api'
import type { ReadTx } from '../../platform/database.ts'
import type { IdentityPorts, Target } from '../identity/public.ts'
import { speakerOf } from '../identity/public.ts'
import type { DataSet } from './data-set.ts'
import { dataSetOf } from './data-set.ts'

type Refused = Readonly<{
  kind: 'REFUSED'
  failure: 'APP_DATA_CHANGED' | 'APP_DATA_NOT_FOUND' | 'NOT_IN_ROLE'
  cause: Extract<MigrationCause, { kind: 'data' }>
}>

// A lake table is no operation of its connector: it is read as the connection's free query is.
const LAKE_READ = OperationId.parse('consultar')

type Lake = readonly Readonly<{
  name: string
  connectionId: ConnectionId
  connectorId: ConnectorId
  columns: readonly Readonly<{ name: string }>[]
}>[]

/** The company's lake tables as their copies marked them, in the lake's spelling (copies). */
export type LakeTablesOf = (tx: ReadTx) => Promise<Lake>

type DataCheckDeps = Readonly<{
  identity: Pick<IdentityPorts, 'mayUseEach'>
  lakeTablesOf: LakeTablesOf
}>

function refused(failure: Refused['failure'], table: string, column?: string): Refused {
  const named = column === undefined ? { table } : { table, column }
  return { kind: 'REFUSED', failure, cause: { kind: 'data', ...named } }
}

/**
 * What each dataset's access is asked of, or the first table or column the datasets read that the
 * company's lake does not have.
 */
function found(
  lake: Lake,
  datasets: readonly Dataset[],
): Refused | Readonly<{ kind: 'FOUND'; targets: Target[] }> {
  const targets: Target[] = []
  for (const { table, columns, window } of datasets) {
    const marked = lake.find((each) => each.name === table)
    if (marked === undefined) return refused('APP_DATA_NOT_FOUND', table)
    const wanted = window === undefined ? columns : [...columns, window.column]
    const column = wanted.find((name) => !marked.columns.some((each) => each.name === name))
    if (column !== undefined) return refused('APP_DATA_NOT_FOUND', table, column)
    const { connectionId, connectorId } = marked
    targets.push({ connectionId, connectorId, operationId: LAKE_READ })
  }
  return { kind: 'FOUND', targets }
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
  const answers =
    speaker === undefined
      ? []
      : await deps.identity.mayUseEach(input.companyId, speaker, read.targets, tx)
  const unread = datasets.find((_, at) => answers[at] !== true)
  return unread === undefined ? merged : refused('NOT_IN_ROLE', unread.table)
}
