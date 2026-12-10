import type { CompanyId, Connection, Revocation } from '@conexus/hub-api'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { AlertDialog, AlertDialogContent } from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { FieldError } from '../../../components/ui/field.tsx'
import { unconfirmedText, writeFailureText } from '../../../platform/hub.ts'
import { lakeTablesQuery } from '../api/lake-queries.ts'
import { sendUnlink } from '../api/queries.ts'
import { unlinkText } from '../lake-text.ts'

const UNCONFIRMED = unconfirmedText('o desligamento', 'Veja a lista.')

// The connection is gone either way; these say that the provider still lists the Conexus as authorized.
const NOT_REVOKED: Partial<Record<Revocation, string>> = {
  REFUSED:
    'Desligamos aqui, mas o fornecedor não aceitou retirar a autorização do Conexus. Retire você mesmo na conta dele.',
  UNREACHABLE:
    'Desligamos aqui, mas não conseguimos avisar o fornecedor. Retire a autorização do Conexus na conta dele.',
  NOT_SENT:
    'Desligamos aqui, mas não conseguimos avisar o fornecedor. Retire a autorização do Conexus na conta dele.',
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
          const text = NOT_REVOKED[revocation]
          if (text === undefined) await leave()
          else setKept(text)
        },
      },
    )
  }

  return (
    <AlertDialog open={props.open} onOpenChange={changeOpen}>
      <AlertDialogContent
        title={`Desligar ${connection.name}?`}
        description={unlinkText(lake.data, lake.isError)}
      >
        {kept !== undefined && (
          <p role="status" className="break-words">
            {kept}
          </p>
        )}
        <FieldError>
          {send.isError ? writeFailureText(send.error, UNCONFIRMED) : undefined}
        </FieldError>
        {kept === undefined ? (
          <div className="flex flex-wrap gap-md">
            <Button
              variant="danger-confirm"
              disabled={send.isPending || lake.isPending}
              onClick={unlink}
            >
              {send.isPending ? 'Desligando…' : 'Desligar'}
            </Button>
            <Button disabled={send.isPending} onClick={() => changeOpen(false)}>
              Cancelar
            </Button>
          </div>
        ) : (
          <Button onClick={() => void leave()}>Fechar</Button>
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}
