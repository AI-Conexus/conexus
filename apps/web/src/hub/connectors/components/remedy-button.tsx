import type { CompanyId, Connection, ConnectorEntry } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { sendLakeRun } from '../api/lake-queries.ts'
import type { Remedy } from '../utils/connection-standing.ts'
import { remedyLabel } from '../utils/connection-standing.ts'
import { ReconnectButton } from './link-dialog.tsx'

/** The one button a connection's standing asks for (card #2425); `allowed` is whether the person may press it. */
export function RemedyButton(props: {
  companyId: CompanyId
  entry: ConnectorEntry
  connection: Connection
  remedy: Remedy
  allowed: boolean
}) {
  const { companyId, entry, connection, remedy } = props
  const { t } = useTranslation('connectors')
  const refused = useId()
  const send = useMutation(sendLakeRun)
  if (remedy === 'CONNECT_AGAIN') {
    return (
      <ReconnectButton
        companyId={companyId}
        entry={entry}
        connection={connection}
        allowed={props.allowed}
      />
    )
  }
  return (
    <span className="flex flex-col items-start gap-xs">
      <Button
        variant="primary"
        size="sm"
        disabled={send.isPending || !props.allowed}
        aria-describedby={props.allowed ? undefined : refused}
        onClick={() =>
          send.mutate({ params: { companyId, connectionId: connection.id }, body: {} })
        }
      >
        {remedyLabel(remedy)}
      </Button>
      {!props.allowed && (
        <p id={refused} className="text-text-2">
          {t('lake.onlyCopyManager')}
        </p>
      )}
      {send.isError && <Alert tone="danger">{sentenceOf(send.error)}</Alert>}
    </span>
  )
}
