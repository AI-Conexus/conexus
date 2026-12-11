import type { CompanyId, Connection, Revocation } from '@conexus/hub-api'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { AlertDialog, AlertDialogContent } from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { FieldError } from '../../../components/ui/field.tsx'
import { unconfirmedText, writeFailureText } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { lakeTablesQuery } from '../api/lake-queries.ts'
import { sendUnlink } from '../api/queries.ts'
import { unlinkText } from '../utils/lake-sentences.ts'

// The connection is gone either way; these say that the provider still lists the Conexus as authorized.
const NOT_REVOKED = {
  REFUSED: 'connectors:revocation.refused',
  UNREACHABLE: 'connectors:revocation.unsent',
  NOT_SENT: 'connectors:revocation.unsent',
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
  const { companyId, connection } = props
  const send = useMutation(sendUnlink)
  const lake = useQuery(lakeTablesQuery(companyId, connection.id))
  const navigate = useNavigate()
  const [kept, setKept] = useState<string | undefined>()

  function changeOpen(next: boolean) {
    send.reset()
    if (!next && kept !== undefined) void leave()
    props.onOpenChange(next)
  }

  async function leave() {
    await navigate({ to: '/companies/$companyId/integrations', params: { companyId } })
  }

  function unlink() {
    send.mutate(
      { params: { companyId, connectionId: connection.id } },
      {
        onSuccess: async ({ revocation }) => {
          if (isNotRevoked(revocation)) setKept(i18n.t(NOT_REVOKED[revocation]))
          else await leave()
        },
      },
    )
  }

  return (
    <AlertDialog open={props.open} onOpenChange={changeOpen}>
      <AlertDialogContent
        title={i18n.t('connectors:connection.unlinkTitle', { name: connection.name })}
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
                unconfirmedText(
                  i18n.t('connectors:unconfirmed.unlink'),
                  i18n.t('connectors:unconfirmed.seeList'),
                ),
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
              {send.isPending
                ? i18n.t('connectors:connection.unlinking')
                : i18n.t('connectors:connection.unlink')}
            </Button>
            <Button disabled={send.isPending} onClick={() => changeOpen(false)}>
              {i18n.t('connectors:cancel')}
            </Button>
          </div>
        ) : (
          <Button onClick={() => void leave()}>{i18n.t('connectors:close')}</Button>
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}
