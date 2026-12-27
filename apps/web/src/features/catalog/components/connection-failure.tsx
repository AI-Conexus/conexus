import type { CompanyId, Connection, ConnectorEntry, LakeRun } from '@conexus/contracts'
import { useLakeTables } from '../../connectors/api/lake-queries.ts'
import { summaryOfLake } from '../api/sources.ts'
import { isFallen } from '../utils/source-state.ts'
import { SourceFailure } from './source-failure.tsx'

/**
 * The strip of a connection the lake copies, from the copy its page reads; nothing until it fell.
 * While those tables are unread, the round the page already knows keeps a fall and its button.
 */
export function connectionFailure(props: {
  companyId: CompanyId
  connection: Connection
  entry: ConnectorEntry
  lastRun: LakeRun | null | undefined
}) {
  return <ConnectionFailure {...props} />
}

function ConnectionFailure(props: {
  companyId: CompanyId
  connection: Connection
  entry: ConnectorEntry
  lastRun: LakeRun | null | undefined
}) {
  const lake = useLakeTables(props.companyId, props.connection.id)
  const source = {
    connection: props.connection,
    entry: props.entry,
    lastRun: lake.data ? summaryOfLake(lake.data) : props.lastRun,
  }
  return isFallen(source) ? (
    <SourceFailure companyId={props.companyId} source={source} lake={lake.data} />
  ) : null
}
