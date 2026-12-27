import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Field, FieldError, FieldLabel } from '../../../components/ui/field.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { isFuture } from '../utils/lake-pick.ts'

/** "Desde": the day the copy starts from, empty for the whole history; a day after today is refused where it is typed. */
export function SinceField(props: {
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  help?: boolean
}) {
  const { t } = useTranslation('connectors')
  const id = useId()
  const future = isFuture(props.value)
  return (
    <Field className="sm:max-w-column">
      <FieldLabel htmlFor={id}>{t('since.label')}</FieldLabel>
      <Input
        id={id}
        type="date"
        disabled={props.disabled}
        aria-invalid={future || undefined}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
      <FieldError>{future ? t('since.future') : ''}</FieldError>
      {!future && props.help !== false && (
        <p className="text-text-2">
          {props.value === '' ? t('since.helpEmpty') : t('since.helpSet')}
        </p>
      )}
    </Field>
  )
}
