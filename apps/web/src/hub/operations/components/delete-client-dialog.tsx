import type { Client } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Form, FormAlert, setServerError, TextField } from '../../../components/form.tsx'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTrigger,
} from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { failurePhrase } from '../../../platform/failure-sentence.ts'
import { HubFailure, unconfirmedText } from '../../../platform/hub.ts'
import { sendDeletion } from '../api/queries.ts'
import { useLeaveClient } from '../utils/leave-client.ts'
import { undecided, useNameConfirmation } from './client-fields.tsx'

const UNCONFIRMED = unconfirmedText('a exclusão', 'Veja a lista antes de tentar de novo.')
const LOST =
  'Saem a empresa, os membros, os convites e o cadastro. Os Projetos, o banco e o lago da empresa também serão apagados. As pessoas continuam com as contas delas.'

/** The confirm button: off until the typed name is the client's, so Enter cannot confirm without it. */
function Confirm({ ready, pending }: { ready: boolean; pending: boolean }) {
  return (
    <Button type="submit" variant="danger-confirm" disabled={!ready || pending}>
      {pending ? 'Apagando…' : 'Apagar cliente'}
    </Button>
  )
}

function DeleteForm({ client, onCancel }: { client: Client; onCancel: () => void }) {
  const leave = useLeaveClient(client.companyId)
  const send = useMutation(sendDeletion)
  const { form, ready } = useNameConfirmation(client.name)

  async function submit({ name }: { name: string }) {
    const body = { name, revision: client.revision }
    try {
      await send.mutateAsync({ params: { companyId: client.companyId }, body })
      await leave('deleted')
    } catch (error) {
      if (error instanceof HubFailure && error.code === 'CLIENT_DELETION_PENDING') {
        // The company is marked now: the page reads again (the write's central invalidation) and offers to finish.
        onCancel()
      } else if (undecided(error))
        form.setError('root.server', { type: 'server', message: UNCONFIRMED })
      else if (!(error instanceof HubFailure)) setServerError(form, error)
      else if (error.code === 'NOT_FOUND') await leave('gone')
      else if (error.code === 'CLIENT_NAME_MISMATCH') setServerError(form, error, 'name')
      else if (error.code === 'CLIENT_STALE') {
        form.setError('root.server', { type: 'server', message: failurePhrase('CLIENT_STALE') })
      } else setServerError(form, error)
    }
  }

  return (
    <Form form={form} onSubmit={submit}>
      <TextField
        name="name"
        label="Digite o nome do cliente"
        type="text"
        autoComplete="off"
        invalid={failurePhrase('CLIENT_NAME_MISMATCH')}
      />
      <FormAlert />
      <Confirm ready={ready} pending={send.isPending} />
      <Button type="button" disabled={send.isPending} onClick={onCancel}>
        Cancelar
      </Button>
    </Form>
  )
}

/**
 * "Apagar cliente": the operator types the client's name to confirm, and the Hub deletes it at the
 * revision this page read (code C38). Closing while it deletes does not undo it.
 */
export function DeleteClientDialog({ client }: { client: Client }) {
  const [open, setOpen] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button variant="danger" />}>Apagar cliente</AlertDialogTrigger>
      <AlertDialogContent title={`Apagar ${client.name}?`} description={LOST}>
        <DeleteForm client={client} onCancel={() => setOpen(false)} />
      </AlertDialogContent>
    </AlertDialog>
  )
}
