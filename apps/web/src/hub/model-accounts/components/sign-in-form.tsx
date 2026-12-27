import type { CompanyId, ModelAccount, Owner, PasteKind, SignInKind } from '@conexus/contracts'
import {
  ACCOUNT_LABEL_MAX_LENGTH,
  completeModelAccountSignIn,
  isDeviceKind,
  startModelAccountSignIn,
} from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useId, useState } from 'react'
import { Controller, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import {
  Form,
  FormAlert,
  SubmitButton,
  setServerError,
  TextField,
  useSchemaForm,
} from '../../../components/form.tsx'
import { buttonVariants, textLink } from '../../../components/ui/button.tsx'
import { Field, FieldError, FieldLabel } from '../../../components/ui/field.tsx'
import { Spinner } from '../../../components/ui/spinner.tsx'
import { dayAndHour } from '../../../platform/dates.ts'
import { HubFailure, sentenceOf, sentenceOfCode } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { sendSignInCompletion, sendSignInPoll, sendSignInStart } from '../api/queries.ts'
import { KIND_NAMES } from '../utils/accounts.ts'
import { Choice } from './choice.tsx'

type Started =
  | { entry: 'paste'; signInId: string; url: string; expiresAt: string; kind: PasteKind }
  | {
      entry: 'device'
      signInId: string
      url: string
      expiresAt: string
      userCode: string
      retryMs: number
    }

const CODE_FIELDS = {
  claude_subscription: {
    label: i18n.t('model-accounts:signIn.anthropicCode'),
    help: i18n.t('model-accounts:signIn.anthropicText'),
    invalid: i18n.t('model-accounts:signIn.pasteCode'),
  },
} as const satisfies Record<PasteKind, { label: string; help: string; invalid: string }>

function isSecure(url: string): boolean {
  return URL.canParse(url) && new URL(url).protocol === 'https:'
}

/** The address to open, as a link only when it is a secure web address the vendor's page uses. */
function OpenAddress({ url }: { url: string }) {
  const { t } = useTranslation('model-accounts')
  const secure = isSecure(url)
  return (
    <div className="flex flex-col gap-xs">
      {secure ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className={textLink}>
          {t('signIn.openPage')}
        </a>
      ) : (
        <p>{t('signIn.openBelow')}</p>
      )}
      <p className="break-all font-mono text-fact text-label text-text-2">{url}</p>
    </div>
  )
}

type Beginning = { kind: SignInKind | undefined; label: string }

function StartForm(props: {
  companyId: CompanyId
  owner: Owner
  kinds: readonly SignInKind[]
  initial: Beginning
  onStarted: (started: Started, beginning: Beginning) => void
}) {
  const { t } = useTranslation('model-accounts')
  const send = useMutation(sendSignInStart)
  const kindId = useId()
  const form = useSchemaForm(startModelAccountSignIn.input.body, {
    owner: props.owner,
    kind: props.initial.kind ?? props.kinds[0],
    label: props.initial.label,
  })
  const kind = useWatch({ control: form.control, name: 'kind' })

  async function submit(values: typeof startModelAccountSignIn.input.body._output) {
    let started: Awaited<ReturnType<typeof send.mutateAsync>>
    try {
      started = await send.mutateAsync({
        params: { companyId: props.companyId },
        body: values,
      })
    } catch (error) {
      return setServerError(form, error)
    }
    const beginning = { kind: values.kind, label: values.label }
    if (started.entry === 'device') return props.onStarted(started, beginning)
    if (isDeviceKind(values.kind)) throw new Error('A paste entry came back for a device kind')
    props.onStarted({ ...started, kind: values.kind }, beginning)
  }

  return (
    <Form form={form} onSubmit={submit}>
      <Field>
        <FieldLabel htmlFor={kindId}>{t('signIn.kind')}</FieldLabel>
        <Controller
          name="kind"
          control={form.control}
          render={({ field }) => (
            <Choice
              id={kindId}
              value={field.value ?? null}
              placeholder={t('signIn.chooseKind')}
              options={props.kinds.map((one) => ({ value: one, label: KIND_NAMES[one] }))}
              onChange={field.onChange}
            />
          )}
        />
      </Field>
      <TextField
        name="label"
        label={t('accountName')}
        type="text"
        autoComplete="off"
        invalid={t('accountNameRule', { accountLabelMaxLength: ACCOUNT_LABEL_MAX_LENGTH })}
      />
      <FormAlert />
      <SubmitButton
        idle={kind && isDeviceKind(kind) ? t('signIn.generateCode') : t('signIn.generateAddress')}
        pending={t('signIn.generating')}
      />
    </Form>
  )
}

function CodeForm(props: {
  companyId: CompanyId
  started: Extract<Started, { entry: 'paste' }>
  onLinked: (account: ModelAccount) => void
  onFailed: (sentence: string) => void
}) {
  const { t } = useTranslation('model-accounts')
  const { started } = props
  const send = useMutation(sendSignInCompletion)
  const form = useSchemaForm(completeModelAccountSignIn.input.body, { code: '' })

  async function submit(values: { code: string }) {
    try {
      const { account } = await send.mutateAsync({
        params: { companyId: props.companyId, signInId: started.signInId },
        body: values,
      })
      props.onLinked(account)
    } catch (error) {
      props.onFailed(sentenceOf(error))
    }
  }

  return (
    <Form form={form} onSubmit={submit}>
      <OpenAddress url={started.url} />
      <p className="text-label text-text-2">
        {t('signIn.addressUntil', { expiresAt: dayAndHour(started.expiresAt) })}
      </p>
      <p className="text-label text-text-2">{CODE_FIELDS[started.kind].help}</p>
      <TextField
        name="code"
        label={CODE_FIELDS[started.kind].label}
        type="text"
        autoComplete="off"
        invalid={CODE_FIELDS[started.kind].invalid}
      />
      <FormAlert />
      <SubmitButton idle={t('signIn.enter')} pending={t('signIn.entering')} />
    </Form>
  )
}

/** What a failed wait does: ends the sign-in, or keeps the wait, with the sentence to show. */
function afterFailedWait(
  error: unknown,
  expiresAt: string,
): { ends: true; sentence: string } | { ends: false; sentence: string | undefined } {
  const keeps =
    error instanceof HubFailure &&
    (error.code === 'MODEL_ACCOUNT_UNAVAILABLE' || error.outcomeUnknown)
  if (!keeps) return { ends: true, sentence: sentenceOf(error) }
  if (Date.now() >= Date.parse(expiresAt)) {
    return { ends: true, sentence: sentenceOfCode('MODEL_ACCOUNT_SIGN_IN_EXPIRED') }
  }
  return {
    ends: false,
    sentence:
      error.code === 'MODEL_ACCOUNT_UNAVAILABLE'
        ? sentenceOfCode('MODEL_ACCOUNT_UNAVAILABLE')
        : undefined,
  }
}

/**
 * The code to type on the vendor's page. The wait asks the Hub once per `retryMs`, by a timer, and
 * a 502 keeps the wait with the Hub's sentence and an answer that did not arrive whole keeps it
 * silent; both stop at the code's hour, and any other failure that settles it sends the person back.
 */
function DeviceView(props: {
  companyId: CompanyId
  started: Extract<Started, { entry: 'device' }>
  onPolling: (polling: boolean) => void
  onLinked: (account: ModelAccount) => void
  onFailed: (sentence: string) => void
}) {
  const { t } = useTranslation('model-accounts')
  const { started } = props
  const poll = useMutation(sendSignInPoll)
  const [turn, setTurn] = useState({ delay: started.retryMs })
  const [unavailable, setUnavailable] = useState<string | undefined>(undefined)
  const polling = useEffectEvent(props.onPolling)
  const linked = useEffectEvent(props.onLinked)
  const failed = useEffectEvent(props.onFailed)
  const { mutateAsync } = poll

  useEffect(() => {
    polling(poll.isPending)
    return () => polling(false)
  }, [poll.isPending])

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      try {
        const reply = await mutateAsync({
          params: { companyId: props.companyId, signInId: started.signInId },
        })
        if (reply.status === 'linked') return linked(reply.account)
        setUnavailable(undefined)
        setTurn({ delay: reply.retryMs })
      } catch (error) {
        const next = afterFailedWait(error, started.expiresAt)
        if (next.ends) return failed(next.sentence)
        setUnavailable(next.sentence)
        setTurn({ delay: started.retryMs })
      }
    }, turn.delay)
    return () => window.clearTimeout(timer)
  }, [turn, mutateAsync, props.companyId, started.signInId, started.retryMs, started.expiresAt])

  return (
    <div className="flex flex-col gap-md">
      <p>{t('signIn.typeCode')}</p>
      <p className="break-all select-all font-mono text-heading">{started.userCode}</p>
      {isSecure(started.url) ? (
        <a
          href={started.url}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ variant: 'primary' })}
        >
          {t('signIn.openOpenai')}
        </a>
      ) : (
        <p className="break-all font-mono text-fact text-text-2">{started.url}</p>
      )}
      <p className="text-label text-text-2">
        {t('signIn.codeUntil', { expiresAt: dayAndHour(started.expiresAt) })}
      </p>
      <FieldError>{unavailable}</FieldError>
      <p className="flex items-center gap-sm text-label text-text-2">
        <Spinner label={t('signIn.waitingLabel')} />
        {t('signIn.waiting')}
      </p>
    </div>
  )
}

/**
 * "Entrar com assinatura": the Hub starts the sign-in and gives the address to open, then the person
 * pastes the code the vendor shows. Whatever ends the sign-in without an account sends the person
 * back to the start, with the Hub's sentence above it.
 */
export function SignInForm(props: {
  companyId: CompanyId
  owner: Owner
  kinds: readonly SignInKind[]
  onLinked: (account: ModelAccount) => void
  /** True while a wait is in the air, so the window can keep its Cancelar off. */
  onPolling: (polling: boolean) => void
}) {
  const [started, setStarted] = useState<Started | undefined>(undefined)
  const [failure, setFailure] = useState<string | undefined>(undefined)
  const [beginning, setBeginning] = useState<Beginning>({ kind: undefined, label: '' })
  function failed(sentence: string) {
    setStarted(undefined)
    setFailure(sentence)
  }
  if (started) {
    return started.entry === 'device' ? (
      <DeviceView
        companyId={props.companyId}
        started={started}
        onPolling={props.onPolling}
        onLinked={props.onLinked}
        onFailed={failed}
      />
    ) : (
      <CodeForm
        companyId={props.companyId}
        started={started}
        onLinked={props.onLinked}
        onFailed={failed}
      />
    )
  }
  return (
    <div className="flex flex-col gap-lg">
      <FieldError tabIndex={-1} ref={(node) => node?.focus()}>
        {failure}
      </FieldError>
      <StartForm
        companyId={props.companyId}
        owner={props.owner}
        kinds={props.kinds}
        initial={beginning}
        onStarted={(next, was) => {
          setFailure(undefined)
          setBeginning(was)
          setStarted(next)
        }}
      />
    </div>
  )
}
