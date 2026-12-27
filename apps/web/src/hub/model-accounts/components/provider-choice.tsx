import type { Provider } from '@conexus/contracts'
import { useId, useState } from 'react'
import { useFormContext } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useFieldError } from '../../../components/form.tsx'
import { Field, FieldError, FieldLabel } from '../../../components/ui/field.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { plain } from '../utils/accounts.ts'
import { Choice } from './choice.tsx'

/**
 * The provider of a key, chosen from the Hub's list: a search field narrows the select's list, and
 * the choice stays said in words when the search hides it.
 */
export function ProviderChoice({ providers }: { providers: readonly Provider[] }) {
  const { t } = useTranslation('model-accounts')
  const { watch, setValue } = useFormContext()
  const [search, setSearch] = useState('')
  const searchId = useId()
  const shown = useFieldError('provider')
  const chosen = String(watch('provider'))
  const wanted = plain(search.trim())
  const matches = providers.filter((one) => plain(one.name).includes(wanted))
  return (
    <>
      <Field>
        <FieldLabel htmlFor={searchId}>{t('provider.search')}</FieldLabel>
        <Input
          id={searchId}
          type="search"
          autoComplete="off"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </Field>
      <Field {...shown.field}>
        <FieldLabel htmlFor={shown.id}>{t('provider.label')}</FieldLabel>
        {matches.length === 0 ? (
          <p className="text-text-2">{t('provider.none')}</p>
        ) : (
          <Choice
            id={shown.id}
            value={chosen === '' ? null : chosen}
            placeholder={t('provider.choose')}
            options={matches.map((one) => ({ value: one.id, label: one.name }))}
            control={shown.control}
            onChange={(next) => setValue('provider', next)}
          />
        )}
        {chosen !== '' && (
          <p className="text-label text-text-2">
            {t('provider.chosen', {
              value: providers.find((one) => one.id === chosen)?.name ?? chosen,
            })}
          </p>
        )}
        <FieldError id={shown.errorId}>{shown.message}</FieldError>
      </Field>
    </>
  )
}
