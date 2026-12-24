import type { CompanyId, Connection, ConnectionId, ConnectorEntry } from '@conexus/hub-api'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HubFailure } from '../../../platform/hub.ts'
import { lakeTablesQuery } from '../api/lake-queries.ts'
import { connectionQuery, REREAD_MS, sendDiscover, sendTest } from '../api/queries.ts'
import { DatabaseLinkDialog } from './database-link.tsx'
import { BridgePanel } from './database-panel.tsx'

export function isGone(error: unknown) {
  return error instanceof HubFailure && error.code === 'CONNECTION_NOT_FOUND'
}

/** A discovery round ends outside this browser, so what it wrote is read again when it stops running. */
function useTablesAfterDiscovery(
  { companyId, connectionId }: { companyId: CompanyId; connectionId: ConnectionId },
  reading: boolean,
) {
  const client = useQueryClient()
  useEffect(() => {
    if (!reading) return
    const { queryKey } = lakeTablesQuery(companyId, connectionId)
    return () => void client.invalidateQueries({ queryKey })
  }, [client, companyId, connectionId, reading])
}

/**
 * The connection as this page knows it and its Testar: a kit connector answers at once; a database
 * starts a discovery round, which takes a minute or two and ends outside this browser.
 */
export function useChecks(at: { companyId: CompanyId; connectionId: ConnectionId }) {
  const { t } = useTranslation('connectors')
  const read = useSuspenseQuery({
    ...connectionQuery(at.companyId, at.connectionId),
    refetchInterval: (query) => {
      const found = query.state.data?.connection
      if (isGone(query.state.error)) return false
      return found?.state === 'REMOVING' || found?.database?.discovery.kind === 'RUNNING'
        ? REREAD_MS
        : false
    },
  })
  const detail = read.data
  const test = useMutation(sendTest)
  const discover = useMutation(sendDiscover)
  const [relinking, setRelinking] = useState(false)
  // An earlier Testar's answer never stands over a disconnection begun after it.
  const removing = detail.connection.state === 'REMOVING'
  const connection = removing ? detail.connection : (test.data?.connection ?? detail.connection)
  const { database } = connection
  useTablesAfterDiscovery(at, database?.discovery.kind === 'RUNNING')
  // Someone else unlinked it: the sentence stays, and so does the way back, but there is nothing left to do here.
  const gone = isGone(test.error) || isGone(discover.error)
  const actions =
    database === null
      ? { busy: test.isPending, onTest: () => test.mutate({ params: at }) }
      : {
          busy: database.discovery.kind === 'RUNNING' || discover.isPending,
          onTest: () => discover.mutate({ params: at }),
          label: t(connection.state === 'ACTIVE' ? 'database.reread' : 'database.test'),
          onReconnect: () => setRelinking(true),
        }
  // The disconnection this page was following ended.
  const left = removing && isGone(read.error) ? read.error : null
  return {
    ...{ detail, connection, database, test, discover, gone, left },
    ...{ actions, relinking, setRelinking },
  }
}

/** What only a database connection shows: its bridge's panel and Conectar de novo. */
export function DatabaseExtras({
  companyId,
  connection,
  entry,
  mayManage,
  relinking,
  onClose,
}: {
  companyId: CompanyId
  connection: Connection
  entry: ConnectorEntry | undefined
  mayManage: boolean
  relinking: boolean
  onClose: () => void
}) {
  return (
    <>
      {connection.database?.reach === 'CLOUDFLARE' && (
        <BridgePanel companyId={companyId} connection={connection} mayManage={mayManage} />
      )}
      {relinking && entry && (
        <DatabaseLinkDialog
          companyId={companyId}
          entry={entry}
          connections={[]}
          reconnecting={connection}
          onClose={onClose}
        />
      )}
    </>
  )
}
