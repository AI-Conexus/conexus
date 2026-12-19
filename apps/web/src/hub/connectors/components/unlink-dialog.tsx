import type { CompanyId, Connection, Revocation } from '@conexus/hub-api'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertDialog, AlertDialogContent } from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { FieldError } from '../../../components/ui/field.tsx'
import { unconfirmedText, writeFailureText } from '../../../platform/hub.ts'
import { lakeTablesQuery } from '../api/lake-queries.ts'
import { sendUnlink } from '../api/queries.ts'
import { unlinkText } from '../utils/lake-sentences.ts'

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
  const [kept, setKept] = useState<string | undefined>()

  function changeOpen(next: boolean) {
    send.reset()
    if (!next && kept !== undefined) void leave()
    props.onOpenChange(next)
  }

  async function leave() {
    await navigate({ from: '/$company', to: '/$company/integrations' })
  }

  function unlink() {
    send.mutate(
      { params: { companyId, connectionId: connection.id } },
      {
        onSuccess: async ({ revocation }) => {
          if (isNotRevoked(revocation)) setKept(t(NOT_REVOKED[revocation]))
          else await leave()
        },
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
