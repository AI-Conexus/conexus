import type { CompanyId, Connection, ConnectorEntry } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { sendLakeRun } from '../api/lake-queries.ts'
import type { Remedy } from '../utils/connection-standing.ts'
import { remedyLabel } from '../utils/connection-standing.ts'
import { ReconnectButton } from './link-dialog.tsx'

/** The one button a connection's standing asks for (card #2425); the caller says who may press it. */
export function RemedyButton(props: {
  companyId: CompanyId
  entry: ConnectorEntry
  connection: Connection
  remedy: Remedy
}) {
  const { companyId, entry, connection, remedy } = props
  const send = useMutation(sendLakeRun)
  if (remedy === 'CONNECT_AGAIN') {
    return <ReconnectButton companyId={companyId} entry={entry} connection={connection} />
  }
  return (
    <span className="flex flex-col items-start gap-xs">
      <Button
        variant="primary"
        size="sm"
        disabled={send.isPending}
        onClick={() =>
          send.mutate({ params: { companyId, connectionId: connection.id }, body: {} })
        }
      >
        {remedyLabel(remedy)}
      </Button>
      {send.isError && <Alert tone="danger">{sentenceOf(send.error)}</Alert>}
    </span>
  )
}
