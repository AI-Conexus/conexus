import type {
  CompanyId,
  Connection,
  ConnectorEntry,
  DatabaseConnectivityKind,
} from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useFormContext } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import type { z } from 'zod'
import {
  Form,
  FormAlert,
  SubmitButton,
  setWriteError,
  useSchemaForm,
} from '../../../components/form.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Dialog, DialogBody, DialogContent, DialogFooter } from '../../../components/ui/dialog.tsx'
import { Label } from '../../../components/ui/label.tsx'
import { RadioGroup, RadioGroupItem } from '../../../components/ui/radio-group.tsx'
import { useAttemptKey } from '../../../lib/attempt-key.ts'
import { unconfirmedText } from '../../../lib/hub.ts'
import { i18n } from '../../../lib/i18n.ts'
import { sendLink, sendReconnect } from '../api/queries.ts'
import { OtherAccount } from './account-question.tsx'
import { Fields, NAME, schemaOf, suggestedName } from './link-fields.tsx'

const REACHES: readonly DatabaseConnectivityKind[] = ['CLOUDFLARE', 'DIRECT']

/** The entry with the address's help said for the reach chosen; the kit's help does not know it (0092). */
function entryFor(entry: ConnectorEntry, reach: DatabaseConnectivityKind): ConnectorEntry {
  const key = `connectors:database.hostHelp.${reach}` as const
  const text = { 'pt-BR': i18n.t(key, { lng: 'pt-BR' }), en: i18n.t(key, { lng: 'en' }) }
  return {
    ...entry,
    fields: entry.fields.map((field) =>
      field.name === 'host' ? { ...field, help: { ...field.help, text } } : field,
    ),
  }
}

function ReachChoice(props: {
  reach: DatabaseConnectivityKind
  onChange: (reach: DatabaseConnectivityKind) => void
}) {
  const { t } = useTranslation('connectors')
  return (
    <fieldset className="flex flex-col gap-sm">
      <legend className="pb-sm font-medium">{t('database.reach.legend')}</legend>
      <RadioGroup
        value={props.reach}
        onValueChange={(value) => {
          const chosen = REACHES.find((kind) => kind === value)
          if (chosen) props.onChange(chosen)
        }}
        className="gap-md"
      >
        {REACHES.map((kind) => (
          <div key={kind} className="flex items-start gap-md">
            <RadioGroupItem value={kind} id={`reach-${kind}`} />
            <Label htmlFor={`reach-${kind}`} className="flex flex-col items-start gap-xs">
              <span className="font-medium">{t(`database.reach.${kind}`)}</span>
              <span className="text-text-2">{t(`database.reach.${kind}Help`)}</span>
            </Label>
          </div>
        ))}
      </RadioGroup>
    </fieldset>
  )
}

function Buttons(props: { reconnecting: boolean; onClose: () => void }) {
  const { t } = useTranslation('connectors')
  const { formState } = useFormContext()
  return (
    <div className="flex flex-wrap gap-md">
      <SubmitButton
        idle={props.reconnecting ? t('reconnect') : t('database.save')}
        pending={t('database.saving')}
      />
      <Button type="button" disabled={formState.isSubmitting} onClick={props.onClose}>
        {t('cancel')}
      </Button>
    </div>
  )
}

type Props = {
  companyId: CompanyId
  entry: ConnectorEntry
  connections: readonly Connection[]
  /** Set for "Conectar de novo": the name and the reach stay as they are. */
  reconnecting?: Connection
  onClose: () => void
}

function DatabaseForm(props: Props) {
  const { t } = useTranslation('connectors')
  const { companyId, entry, reconnecting } = props
  const link = useMutation(sendLink)
  const resend = useMutation(sendReconnect)
  const attempt = useAttemptKey()
  const navigate = useNavigate()
  const [reach, setReach] = useState<DatabaseConnectivityKind>(
    reconnecting?.database?.reach ?? 'CLOUDFLARE',
  )
  // Widened to the connector's own fields, which the schema's static shape does not name.
  const schema: z.ZodType<Record<string, string>, Record<string, string>> = schemaOf(entry)
  const form = useSchemaForm(schema, {
    [NAME]: reconnecting?.name ?? suggestedName(entry, props.connections),
    ...Object.fromEntries(
      entry.fields.map((field) => [
        field.name,
        field.name === 'port' ? String(entry.database?.defaultPort ?? '') : '',
      ]),
    ),
  })

  async function send(name: string, credential: Record<string, string>): Promise<Connection> {
    if (reconnecting !== undefined) {
      const sent = await resend.mutateAsync({
        params: { companyId, connectionId: reconnecting.id },
        body: { credential, reach },
      })
      return sent.connection
    }
    const sent = await attempt((attemptKey) =>
      link.mutateAsync({
        params: { companyId },
        body: { connector: entry.id, name, credential, reach },
        attemptKey,
      }),
    )
    return sent.connection
  }

  async function submit(values: Record<string, string>) {
    const { [NAME]: name = '', ...credential } = values
    try {
      const connection = await send(name, credential)
      form.reset()
      props.onClose()
      await navigate({
        from: '/$company',
        to: '/$company/data/sources/$connection',
        params: { connection: connection.slug },
      })
    } catch (error) {
      setWriteError(form, error, unconfirmedText(t('unconfirmed.link'), t('unconfirmed.retry')), {
        CONNECTION_NAME_INVALID: NAME,
        CONNECTION_NAME_TAKEN: NAME,
        ADDRESS_NOT_PUBLIC: 'host',
        ADDRESS_NOT_IPV4: 'host',
        ADDRESS_MALFORMED: 'host',
        PORT_NOT_REACHABLE: 'port',
      })
    }
  }

  return (
    <Form form={form} onSubmit={submit} fill>
      <DialogBody>
        <fieldset disabled={form.formState.isSubmitting} className="grid min-w-0 gap-xl">
          {reconnecting === undefined && <ReachChoice reach={reach} onChange={setReach} />}
          <div className="grid min-w-0 gap-xl md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <Fields entry={entryFor(entry, reach)} reconnecting={reconnecting} />
          </div>
          {reconnecting !== undefined && (
            <OtherAccount companyId={companyId} connectionId={reconnecting.id} />
          )}
        </fieldset>
      </DialogBody>
      <DialogFooter>
        <FormAlert />
        <Buttons reconnecting={reconnecting !== undefined} onClose={props.onClose} />
      </DialogFooter>
    </Form>
  )
}

/** "Ligar" for a database: how the Conexus reaches it, then its fields. */
export function DatabaseLinkDialog(props: Props) {
  const { t } = useTranslation('connectors')
  return (
    <Dialog open onOpenChange={(open) => open || props.onClose()}>
      <DialogContent
        title={props.reconnecting ? t('reconnect') : t('link.system', { name: props.entry.name })}
        description={t('link.keysStored')}
        size="fields"
      >
        <DatabaseForm {...props} />
      </DialogContent>
    </Dialog>
  )
}
