import type { CompanyId, FailureCode, ModelAccount, Owner, Provider } from '@conexus/contracts'
import { ACCOUNT_LABEL_MAX_LENGTH, connectModelAccount } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  Form,
  FormAlert,
  SubmitButton,
  setWriteError,
  TextField,
  useSchemaForm,
} from '../../../components/form.tsx'
import { useAttemptKey } from '../../../platform/attempt-key.ts'
import { unconfirmedText } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { sendConnection } from '../api/queries.ts'
import { ProviderChoice } from './provider-choice.tsx'

const UNCONFIRMED = unconfirmedText(
  i18n.t('model-accounts:unconfirmed.link'),
  i18n.t('model-accounts:unconfirmed.retry'),
)

/** The refusals that belong on a field of the form (web W23). */
const FIELD_OF: Partial<Record<FailureCode, 'provider' | 'label' | 'key'>> = {
  MODEL_PROVIDER_UNKNOWN: 'provider',
  MODEL_ACCOUNT_LABEL_INVALID: 'label',
  MODEL_ACCOUNT_INVALID: 'key',
}

/**
 * "Ligar conta" by an API key: the Hub seals it and answers with its last four characters, never the
 * key, and the field is cleared once it is linked. The attempt key stays until the Hub settles the
 * outcome (web W24); a key the Hub refused stays in its field, for the person to correct.
 */
export function KeyForm(props: {
  companyId: CompanyId
  owner: Owner
  providers: readonly Provider[]
  onLinked: (account: ModelAccount) => void
}) {
  const { t } = useTranslation('model-accounts')
  const send = useMutation(sendConnection)
  const attempt = useAttemptKey()
  const form = useSchemaForm(connectModelAccount.input.body, {
    owner: props.owner,
    provider: '',
    label: '',
    key: '',
  })

  async function submit(values: typeof connectModelAccount.input.body._output) {
    try {
      const { account } = await attempt((attemptKey) =>
        send.mutateAsync({ params: { companyId: props.companyId }, body: values, attemptKey }),
      )
      form.reset()
      props.onLinked(account)
    } catch (error) {
      setWriteError(form, error, UNCONFIRMED, FIELD_OF)
    }
  }

  return (
    <Form form={form} onSubmit={submit}>
      <ProviderChoice providers={props.providers} />
      <TextField
        name="label"
        label={t('accountName')}
        type="text"
        autoComplete="off"
        invalid={t('accountNameRule', { accountLabelMaxLength: ACCOUNT_LABEL_MAX_LENGTH })}
      />
      <TextField
        name="key"
        label={t('kind.apiKey')}
        type="password"
        autoComplete="off"
        invalid={t('key.paste')}
      />
      <FormAlert />
      <SubmitButton idle={t('linkAccount')} pending={t('linking')} />
    </Form>
  )
}
