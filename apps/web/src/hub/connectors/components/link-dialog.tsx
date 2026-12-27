import type { CompanyId, Connection, ConnectorEntry } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import type { ComponentProps, ReactNode } from 'react'
import { useId, useState } from 'react'
import { useFormContext, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import {
  Form,
  FormAlert,
  SubmitButton,
  setWriteError,
  useSchemaForm,
} from '../../../components/form.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Dialog, DialogBody, DialogContent, DialogFooter } from '../../../components/ui/dialog.tsx'
import { Notice } from '../../../components/ui/notice.tsx'
import { cn } from '../../../platform/cn.ts'
import { HubFailure, sentenceOf, unconfirmedText } from '../../../platform/hub.ts'
import { textOf } from '../../../platform/i18n.ts'
import { sendReconnect, sendSignInStart } from '../api/queries.ts'
import type { SameAccount } from './account-question.tsx'
import { AccountQuestion, OtherAccount } from './account-question.tsx'
import { DatabaseLinkDialog } from './database-link.tsx'
import { Fields, NAME, schemaOf, suggestedName } from './link-fields.tsx'

/**
 * "É a mesma conta?": asked once the Hub says it cannot tell, then sent with the keys. The question
 * and its answer are of the keys in the fields: another value in any of them takes both away.
 */
function useAccountQuestion(keys: string) {
  const [question, setQuestion] = useState<{ keys: string; same: SameAccount } | null>(null)
  const standing = question?.keys === keys ? question : null
  const same = standing?.same ?? ''
  return {
    asked: standing !== null,
    same,
    answer: (value: SameAccount) => setQuestion({ keys, same: value }),
    body: same === '' ? {} : { sameAccount: same === 'yes' },
    askedBy(error: unknown) {
      const unknown = error instanceof HubFailure && error.code === 'CONNECTION_ACCOUNT_UNKNOWN'
      if (unknown) setQuestion({ keys, same: '' })
      return unknown
    },
  }
}

function Buttons(props: {
  entry: ConnectorEntry
  leaving: boolean
  unanswered?: boolean
  onClose: () => void
}) {
  const { t } = useTranslation('connectors')
  const { entry, leaving } = props
  const { formState } = useFormContext()
  const busy = formState.isSubmitting || leaving
  return (
    <div className="flex flex-wrap gap-md">
      {entry.auth === 'oauth2_code' ? (
        <Button type="submit" variant="primary" disabled={busy}>
          {t('signIn.continue', { name: entry.name })}
        </Button>
      ) : (
        <SubmitButton idle={t('reconnect')} pending={t('linking')} disabled={props.unanswered} />
      )}
      <Button type="button" disabled={busy} onClick={props.onClose}>
        {t('cancel')}
      </Button>
    </div>
  )
}

/** Said before the system's file picker: what the person picks there reaches others. */
function PickShared({ className }: { className?: string }) {
  const { t } = useTranslation('connectors')
  return (
    <div className={cn('max-w-message', className)}>
      <Notice>{t('filePick.shared')}</Notice>
    </div>
  )
}

/** A trip back to the provider on a link that exists: what it will do, then the provider. */
function ReturnDialog(props: {
  companyId: CompanyId
  entry: ConnectorEntry
  connection: Connection
  title: string
  /** What the person reads before leaving. */
  warning: ReactNode
  onClose: () => void
}) {
  const { t } = useTranslation('connectors')
  const { entry, connection } = props
  const go = useSignInStart(props.companyId)
  const [leaving, setLeaving] = useState(false)
  const [failure, setFailure] = useState<unknown>(null)

  async function choose() {
    setLeaving(true)
    setFailure(null)
    try {
      await go({ connectionId: connection.id })
    } catch (error) {
      setLeaving(false)
      setFailure(error)
    }
  }
  return (
    <Dialog open onOpenChange={(open) => open || props.onClose()}>
      <DialogContent
        title={props.title}
        description={t('signIn.window', { name: entry.name })}
        size="ask"
      >
        <DialogBody>
          {props.warning}
          {failure !== null && <Alert tone="danger">{sentenceOf(failure)}</Alert>}
        </DialogBody>
        <DialogFooter>
          <div className="flex flex-wrap gap-md">
            <Button variant="primary" disabled={leaving} onClick={() => void choose()}>
              {t('signIn.continue', { name: entry.name })}
            </Button>
            <Button disabled={leaving} onClick={props.onClose}>
              {t('cancel')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Choosing more files, for a system whose login ends on its file picker; nothing for any other. */
export function ChooseFilesButton(props: {
  companyId: CompanyId
  entry: ConnectorEntry
  connection: Connection
  variant?: 'primary'
  /** False for who may not: the button stays, disabled. */
  allowed: boolean
}) {
  const [asking, setAsking] = useState(false)
  const { filePick } = props.entry
  if (filePick === undefined) return null
  const label = textOf(filePick.choose)
  return (
    <>
      <Button variant={props.variant} disabled={!props.allowed} onClick={() => setAsking(true)}>
        {label}
      </Button>
      {asking && (
        <ReturnDialog
          {...props}
          title={label}
          warning={<PickShared />}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  )
}

/**
 * The form of a trip to the provider (the name, then the provider's own page) and of "Conectar de
 * novo" with pasted keys: the fields build themselves from the catalog, the Client ID to the eye
 * and the others hidden. A first link by pasted keys is the window of `link-window.tsx`. What the
 * Hub refused stays in its fields.
 */
function LinkForm(props: {
  companyId: CompanyId
  entry: ConnectorEntry
  connections: readonly Connection[]
  reconnecting: Connection | undefined
  onClose: () => void
}) {
  const { t } = useTranslation('connectors')
  const { companyId, entry, reconnecting } = props
  const resend = useMutation(sendReconnect)
  const go = useSignInStart(companyId)
  const oauth = entry.auth === 'oauth2_code'
  const [leaving, setLeaving] = useState(false)
  const navigate = useNavigate()
  const form = useSchemaForm(schemaOf(entry), {
    [NAME]: reconnecting?.name ?? suggestedName(entry, props.connections),
    ...Object.fromEntries(entry.fields.map((field) => [field.name, ''])),
  })
  const account = useAccountQuestion(JSON.stringify(useWatch({ control: form.control })))

  async function reconnect(target: Connection, credential: Record<string, string>) {
    await resend.mutateAsync({
      params: { companyId, connectionId: target.id },
      body: { credential, ...account.body },
    })
    form.reset()
    props.onClose()
    await navigate({
      from: '/$company',
      to: '/$company/data/sources/$connection',
      params: { connection: target.slug },
      search: { testar: true },
    })
  }

  async function submit(values: Record<string, string>) {
    const { [NAME]: name = '', ...credential } = values
    try {
      if (oauth) {
        await go({ connector: entry.id, name })
        // The window stays as it is, busy: the browser is leaving for the provider.
        setLeaving(true)
        return
      }
      if (reconnecting === undefined)
        throw new RangeError('A first link by keys opens the window Ligar')
      await reconnect(reconnecting, credential)
    } catch (error) {
      if (account.askedBy(error)) return
      setWriteError(form, error, unconfirmedText(t('unconfirmed.link'), t('unconfirmed.retry')), {
        CONNECTION_NAME_INVALID: NAME,
        CONNECTION_NAME_TAKEN: NAME,
      })
    }
  }

  return (
    <Form form={form} onSubmit={submit} fill>
      <DialogBody>
        <fieldset
          disabled={form.formState.isSubmitting || leaving}
          className={cn(
            'grid min-w-0 gap-xl',
            !oauth && 'md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]',
          )}
        >
          <Fields entry={entry} reconnecting={reconnecting} />
        </fieldset>
        {account.asked && <AccountQuestion value={account.same} onValueChange={account.answer} />}
        {entry.filePick && <PickShared className="mt-lg" />}
      </DialogBody>
      <DialogFooter>
        <FormAlert />
        <Buttons
          entry={entry}
          leaving={leaving}
          unanswered={account.asked && account.same === ''}
          onClose={props.onClose}
        />
      </DialogFooter>
    </Form>
  )
}

/** Asks the Hub for the address of the provider's authorization and goes there; the page leaves, so nothing is reset. */
function useSignInStart(companyId: CompanyId) {
  const start = useMutation(sendSignInStart)
  return async function go(
    body: { connector: string; name: string } | { connectionId: Connection['id'] },
  ) {
    const { url } = await start.mutateAsync({ params: { companyId }, body })
    globalThis.location.assign(url)
  }
}

/** The window "Ligar" opens, in the middle of the screen like "Novo projeto"; with `reconnecting`, the keys of that connection again. */
export function LinkDialog(props: {
  companyId: CompanyId
  entry: ConnectorEntry
  connections: readonly Connection[]
  reconnecting?: Connection
  onClose: () => void
}) {
  const { t } = useTranslation('connectors')
  const oauth = props.entry.auth === 'oauth2_code'
  return (
    <Dialog open onOpenChange={(open) => open || props.onClose()}>
      <DialogContent
        title={props.reconnecting ? t('reconnect') : t('link.system', { name: props.entry.name })}
        description={oauth ? t('signIn.window', { name: props.entry.name }) : t('link.keysStored')}
        size={oauth ? 'ask' : 'fields'}
      >
        <LinkForm {...props} reconnecting={props.reconnecting} />
      </DialogContent>
    </Dialog>
  )
}

/** A database's keys go with how the Conexus reaches it, so its window is its own. */
function KeysDialog(props: ComponentProps<typeof LinkDialog>) {
  if (props.entry.database !== null) return <DatabaseLinkDialog {...props} />
  return <LinkDialog {...props} />
}

/**
 * "Conectar de novo" on a refused connection: a window first says what another account does, then
 * the provider for an OAuth connector, or the keys, with the name fixed.
 */
export function ReconnectButton(props: {
  companyId: CompanyId
  entry: ConnectorEntry
  connection: Connection
  /** False for who may not: the button stays, disabled, and says who may. */
  allowed: boolean
}) {
  const { t } = useTranslation('connectors')
  const { companyId, entry, connection } = props
  const [asking, setAsking] = useState(false)
  const refused = useId()
  return (
    <div className="flex flex-col items-start gap-sm">
      <Button
        variant="primary"
        disabled={!props.allowed}
        aria-describedby={props.allowed ? undefined : refused}
        onClick={() => setAsking(true)}
      >
        {t('reconnect')}
      </Button>
      {!props.allowed && (
        <p id={refused} className="text-text-2">
          {t('integrations.memberOnly')}
        </p>
      )}
      {asking && entry.auth === 'oauth2_code' && (
        <ReturnDialog
          companyId={companyId}
          entry={entry}
          connection={connection}
          title={t('reconnect')}
          warning={<OtherAccount companyId={companyId} connectionId={connection.id} />}
          onClose={() => setAsking(false)}
        />
      )}
      {asking && entry.auth !== 'oauth2_code' && (
        <KeysDialog
          companyId={companyId}
          entry={entry}
          connections={[]}
          reconnecting={connection}
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  )
}
