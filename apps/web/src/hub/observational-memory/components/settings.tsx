import { ModelId } from '@conexus/hub-api'
import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { SettingsSection } from '../../../components/settings-section.tsx'
import { Field, FieldError, FieldLabel } from '../../../components/ui/field.tsx'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/ui/select.tsx'
import { writeFailureText } from '../../../platform/hub.ts'
import { accountsQuery } from '../../model-accounts/api/queries.ts'
import { modelLabel } from '../../model-accounts/utils/model-label.ts'
import {
  observationalMemoryModelsQuery,
  setObservationalMemoryModelMutation,
} from '../api/queries.ts'

const route = getRouteApi('/_app/companies/$companyId_/settings/observational-memory')

/** The select's value for the role that follows the model of each conversation. */
const FOLLOW = 'follow'
/** The select's value for the cheapest model of the account; it is the saved choice's own word. */
const AUTO = 'auto'

/** The company's Observer and Reflector models: the default is the cheapest model of the account; the two are chosen apart. */
export function ObservationalMemorySettings() {
  const { t } = useTranslation('observational-memory')
  const { companyId } = route.useParams()
  const { observer, reflector } = useSuspenseQuery(observationalMemoryModelsQuery(companyId)).data
  const accounts = useSuspenseQuery(accountsQuery(companyId)).data
  const save = useMutation(setObservationalMemoryModelMutation)
  const models = accounts.choices.company.flatMap((provider) => provider.models)
  const options = [
    { value: AUTO, label: t('automatic') },
    { value: FOLLOW, label: t('followsConversation') },
    ...models.map((model) => ({ value: model.id, label: modelLabel(model.id) })),
  ]

  function select(role: 'observer' | 'reflector', value: string) {
    save.mutate({
      params: { companyId },
      body: { role, model: value === FOLLOW ? null : value === AUTO ? AUTO : ModelId.parse(value) },
    })
  }

  function selector(role: 'observer' | 'reflector', value: string | null, label: string) {
    return (
      <Field>
        <FieldLabel htmlFor={`om-${role}`}>{label}</FieldLabel>
        <Select
          id={`om-${role}`}
          value={value ?? FOLLOW}
          items={options}
          disabled={!accounts.mayManage || save.isPending}
          onValueChange={(next) => next !== null && select(role, next)}
        >
          <SelectTrigger aria-label={label} className="max-w-column">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldError>
          {save.isError && save.variables?.body.role === role
            ? writeFailureText(save.error, t('saveUnconfirmed'))
            : undefined}
        </FieldError>
      </Field>
    )
  }

  return (
    <div className="flex flex-col gap-2xl">
      <SettingsSection
        id="observer"
        title={t('observer.title')}
        description={t('observer.description')}
      >
        {selector('observer', observer, t('observer.model'))}
      </SettingsSection>
      <SettingsSection id="reflector" title={t('reflector.title')}>
        {selector('reflector', reflector, t('reflector.model'))}
        {!accounts.mayManage && <p className="text-text-2">{t('adminOnly')}</p>}
      </SettingsSection>
    </div>
  )
}
