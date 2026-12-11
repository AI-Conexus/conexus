import type { Client, ClientLake } from '@conexus/hub-api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ReactNode, RefObject } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Form, FormAlert, setServerError, TextField } from '../../../components/form.tsx'
import { SectionTitle } from '../../../components/list.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTrigger,
} from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { clockOf, dayOf } from '../../../platform/dates.ts'
import { failurePhrase } from '../../../platform/failure-sentence.ts'
import { HubFailure, sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { clientLakeQuery, sendLakeCreation, sendLakeDeletion } from '../api/queries.ts'
import { useNameConfirmation } from './client-fields.tsx'

const LOST = i18n.t('operations:lake.deleteWarning')
const OUTDATED = i18n.t('operations:lake.outdated')

/**
 * Set when an action of the block starts: the control that has the focus may leave with the state it
 * belongs to, and the block then takes the focus (design V30).
 */
type Acted = RefObject<boolean>

/** The lake the Hub answered, kept as the block's state until the next read. */
function useKeep(client: Client) {
  const queryClient = useQueryClient()
  const { queryKey } = clientLakeQuery(client.companyId)
  return (answer: { lake: ClientLake }) => queryClient.setQueryData(queryKey, answer)
}

/** "Criar o lago", and "Tentar de novo" after a failed creation: a refusal leaves the block as it was. */
function CreateLake({ client, label, acted }: { client: Client; label: string; acted: Acted }) {
  const { t } = useTranslation('operations')
  const keep = useKeep(client)
  const send = useMutation({
    ...sendLakeCreation,
    onMutate: () => {
      acted.current = true
    },
    onSuccess: keep,
  })
  return (
    <div className="flex flex-col items-start gap-sm">
      <Button
        className="max-sm:w-full"
        disabled={send.isPending}
        onClick={() => send.mutate({ params: { companyId: client.companyId } })}
      >
        {send.isPending ? t('creating') : label}
      </Button>
      {send.isError && <Alert tone="danger">{sentenceOf(send.error)}</Alert>}
    </div>
  )
}

function DeleteForm({
  client,
  acted,
  onDone,
}: {
  client: Client
  acted: Acted
  onDone: () => void
}) {
  const { t } = useTranslation('operations')
  const keep = useKeep(client)
  const send = useMutation(sendLakeDeletion)
  const { form, ready } = useNameConfirmation(client.name)

  async function submit({ name }: { name: string }) {
    acted.current = true
    try {
      keep(await send.mutateAsync({ params: { companyId: client.companyId }, body: { name } }))
      onDone()
    } catch (error) {
      if (error instanceof HubFailure && error.code === 'CLIENT_NAME_MISMATCH') {
        setServerError(form, error, 'name')
      } else form.setError('root.server', { type: 'server', message: sentenceOf(error) })
    }
  }

  return (
    <Form form={form} onSubmit={submit}>
      <TextField
        name="name"
        label={t('lake.typeToConfirm', { name: client.name })}
        type="text"
        autoComplete="off"
        invalid={failurePhrase('CLIENT_NAME_MISMATCH')}
      />
      <FormAlert />
      <Button type="submit" variant="danger-confirm" disabled={!ready || send.isPending}>
        {send.isPending ? t('deleting') : t('lake.delete')}
      </Button>
      <Button type="button" disabled={send.isPending} onClick={onDone}>
        {t('cancel')}
      </Button>
    </Form>
  )
}

/** "Apagar o lago": at once and for good, once the company's name is typed (decision B). */
function DeleteLake({ client, acted }: { client: Client; acted: Acted }) {
  const { t } = useTranslation('operations')
  const [open, setOpen] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button variant="danger" className="max-sm:w-full" />}>
        {t('lake.delete')}
      </AlertDialogTrigger>
      <AlertDialogContent title={t('lake.deleteTitle', { name: client.name })} description={LOST}>
        <DeleteForm client={client} acted={acted} onDone={() => setOpen(false)} />
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** "Tentar apagar de novo": the deletion already confirmed, sent again with no name to type. */
function DeleteAgain({ client, acted }: { client: Client; acted: Acted }) {
  const { t } = useTranslation('operations')
  const keep = useKeep(client)
  const send = useMutation({
    ...sendLakeDeletion,
    onMutate: () => {
      acted.current = true
    },
    onSuccess: keep,
  })
  return (
    <div className="flex flex-col items-start gap-sm">
      <Button
        className="max-sm:w-full"
        variant="danger"
        disabled={send.isPending}
        onClick={() =>
          send.mutate({ params: { companyId: client.companyId }, body: { name: client.name } })
        }
      >
        {send.isPending ? t('deleting') : t('lake.retryDelete')}
      </Button>
      {send.isError && <Alert tone="danger">{sentenceOf(send.error)}</Alert>}
    </div>
  )
}

function stateOf(client: Client, lake: ClientLake, acted: Acted): ReactNode {
  switch (lake.state) {
    case 'NONE':
      return (
        <>
          <p>{i18n.t('operations:lake.none')}</p>
          <CreateLake client={client} label={i18n.t('operations:lake.create')} acted={acted} />
        </>
      )
    case 'CREATING':
      return (
        <div role="status" className="flex flex-col gap-xs">
          <p>{i18n.t('operations:lake.creating')}</p>
          <p className="text-text-2">
            {i18n.t('operations:lake.startedAt', { since: clockOf(lake.since) })}
          </p>
        </div>
      )
    case 'READY':
      return (
        <div className="flex flex-col gap-md sm:flex-row sm:items-end sm:justify-between">
          <div className="flex min-w-0 flex-col gap-xs">
            <p className="break-words">
              <Trans
                i18n={i18n}
                ns="operations"
                i18nKey="lake.ready"
                values={{
                  bucket: lake.bucket,
                  region: lake.region,
                  day: dayOf(lake.readyAt),
                  hour: clockOf(lake.readyAt),
                }}
                components={{
                  bucket: <code className="break-all" />,
                  region: <span className="whitespace-nowrap" />,
                }}
              />
            </p>
            {lake.outdated && <p>{OUTDATED}</p>}
          </div>
          <div className="shrink-0">
            <DeleteLake client={client} acted={acted} />
          </div>
        </div>
      )
    case 'FAILED':
      return (
        <>
          <p>{i18n.t('operations:lake.createFailed')}</p>
          <CreateLake client={client} label={i18n.t('operations:retry')} acted={acted} />
        </>
      )
    case 'DELETING':
      return <p role="status">{i18n.t('operations:lake.deletingNow')}</p>
    case 'DELETE_FAILED':
      return (
        <>
          <p>{i18n.t('operations:lake.deleteFailed')}</p>
          <DeleteAgain client={client} acted={acted} />
        </>
      )
    default:
      return lake satisfies never
  }
}

/**
 * "Lago de dados" on a client's page (decision A): the lake's six states, read again every 5 s
 * while it moves; a read that fails stays in the block and the rest of the page stands.
 */
export function ClientLakeBlock({ client }: { client: Client }) {
  const { t } = useTranslation('operations')
  const read = useQuery(clientLakeQuery(client.companyId))
  const block = useRef<HTMLElement>(null)
  const acted = useRef(false)
  const state = read.data?.lake.state
  // The state an action led to: when its control left with the state before, the focus fell to the
  // page, and the block takes it (QA of PR 1248, finding 3).
  useEffect(() => {
    if (state === undefined || !acted.current) return
    acted.current = false
    if (document.activeElement === document.body) block.current?.focus()
  }, [state])
  return (
    <section
      ref={block}
      tabIndex={-1}
      aria-label={t('lake.title')}
      className="flex min-w-0 flex-col gap-md"
    >
      <SectionTitle>{t('lake.title')}</SectionTitle>
      {read.data !== undefined ? (
        stateOf(client, read.data.lake, acted)
      ) : read.isError ? (
        <div className="flex flex-col items-start gap-sm">
          <p>{t('lake.unreadable')}</p>
          <Button className="max-sm:w-full" onClick={() => void read.refetch()}>
            {t('retry')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-xs">
          <Skeleton className="w-3/4" />
          <Skeleton className="w-1/2" />
        </div>
      )}
    </section>
  )
}
