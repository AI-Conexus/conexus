import type { CompanyId, Connection, ConnectionDetail, Revocation } from '@conexus/contracts'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertDialog, AlertDialogContent } from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { FieldError } from '../../../components/ui/field.tsx'
import { HubFailure, unconfirmedText, writeFailureText } from '../../../platform/hub.ts'
import { lakeTablesQuery } from '../api/lake-queries.ts'
import { connectionQuery, sendUnlink } from '../api/queries.ts'
import { unlinkText } from '../utils/lake-sentences.ts'
import { isGone } from './database-connection.tsx'

// The connection is gone either way; these say that the provider still lists the Conexus as authorized.
const NOT_REVOKED = {
  REFUSED: 'revocation.refused',
  UNREACHABLE: 'revocation.unsent',
  NOT_SENT: 'revocation.unsent',
} as const satisfies Partial<Record<Revocation, string>>

function isNotRevoked(revocation: Revocation): revocation is keyof typeof NOT_REVOKED {
  return Object.hasOwn(NOT_REVOKED, revocation)
}

export function UnlinkDialog(props: {
  companyId: CompanyId
  connection: Connection
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation('connectors')
  const { companyId, connection } = props
  const send = useMutation(sendUnlink)
  const lake = useQuery(lakeTablesQuery(companyId, connection.id))
  const navigate = useNavigate()
  const client = useQueryClient()
  const [kept, setKept] = useState<string | undefined>()

  function changeOpen(next: boolean) {
    send.reset()
    if (!next && kept !== undefined) void leave()
    props.onOpenChange(next)
  }

  async function leave() {
    await navigate({ from: '/$company', to: '/$company/data/sources' })
  }

  /**
   * No answer within the browser's deadline: the Hub goes on, so the window gives way to what the
   * Hub says of the connection, read again after the write (the cache's rule, web W12).
   */
  async function unanswered(error: unknown) {
    if (error instanceof HubFailure && !error.outcomeUnknown) return
    const now = client.getQueryState(connectionQuery(companyId, connection.id).queryKey)
    const data = client.getQueryData<ConnectionDetail>(
      connectionQuery(companyId, connection.id).queryKey,
    )
    if (isGone(now?.error)) await leave()
    else if (data?.connection.state === 'REMOVING') changeOpen(false)
  }

  function unlink() {
    send.mutate(
      { params: { companyId, connectionId: connection.id } },
      {
        onSuccess: async ({ revocation }) => {
          if (isNotRevoked(revocation)) setKept(t(NOT_REVOKED[revocation]))
          else await leave()
        },
        onError: unanswered,
      },
    )
  }

  return (
    <AlertDialog open={props.open} onOpenChange={changeOpen}>
      <AlertDialogContent
        title={t('connection.unlinkTitle', { name: connection.name })}
        description={unlinkText(lake.data, lake.isError)}
      >
        {kept !== undefined && (
          <p role="status" className="break-words">
            {kept}
          </p>
        )}
        <FieldError>
          {send.isError
            ? writeFailureText(
                send.error,
                unconfirmedText(t('unconfirmed.unlink'), t('unconfirmed.seeList')),
              )
            : undefined}
        </FieldError>
        {kept === undefined ? (
          <div className="flex flex-wrap gap-md">
            <Button
              variant="danger-confirm"
              disabled={send.isPending || lake.isPending}
              onClick={unlink}
            >
              {send.isPending ? t('connection.unlinking') : t('connection.unlink')}
            </Button>
            <Button disabled={send.isPending} onClick={() => changeOpen(false)}>
              {t('cancel')}
            </Button>
          </div>
        ) : (
          <Button onClick={() => void leave()}>{t('close')}</Button>
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}
