import type { CompanyId } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { sendLakeRun } from '../../connectors/api/lake-queries.ts'
import { ReconnectButton } from '../../connectors/components/link-dialog.tsx'
import type { Source } from '../api/sources.ts'
import { useMay } from '../utils/member.ts'
import { isFallen } from '../utils/source-state.ts'

/** Religar: connect again when the system refused, or a new round after a failed copy. */
export function SourceReconnect({ companyId, source }: { companyId: CompanyId; source: Source }) {
  const { t } = useTranslation('copies')
  const may = useMay()
  const send = useMutation(sendLakeRun)
  const { connection, entry } = source
  if (!may.manageCopies || !isFallen(source)) return null
  if (connection.state === 'NEEDS_REAUTH') {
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
        {t('sources.reconnect')}
      </Button>
      {send.isError && <Alert tone="danger">{sentenceOf(send.error)}</Alert>}
    </span>
  )
}
