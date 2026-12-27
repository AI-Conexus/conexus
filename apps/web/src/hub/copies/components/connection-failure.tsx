import type { CompanyId, Connection, ConnectorEntry } from '@conexus/hub-api'
import { useLakeTables } from '../../connectors/api/lake-queries.ts'
import { summaryOfLake } from '../api/sources.ts'
import { isFallen } from '../utils/source-state.ts'
import { SourceFailure } from './source-failure.tsx'

/** The strip of a connection the lake copies, from the copy its page reads; nothing until it fell. */
export function connectionFailure(props: {
  companyId: CompanyId
  connection: Connection
  entry: ConnectorEntry
}) {
  return <ConnectionFailure {...props} />
}

function ConnectionFailure(props: {
  companyId: CompanyId
  connection: Connection
  entry: ConnectorEntry
}) {
  const lake = useLakeTables(props.companyId, props.connection.id)
  const source = {
    connection: props.connection,
    entry: props.entry,
    lastRun: lake.data ? summaryOfLake(lake.data) : undefined,
  }
  return isFallen(source) ? (
    <SourceFailure companyId={props.companyId} source={source} lake={lake.data} />
  ) : null
}
