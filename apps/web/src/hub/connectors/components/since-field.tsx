import { useId } from 'react'
import { Field, FieldError, FieldLabel } from '../../../components/ui/field.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { i18n } from '../../../platform/i18n.ts'
import { isFuture } from '../utils/lake-pick.ts'

/** "Desde": the day the copy starts from, empty for the whole history; a day after today is refused where it is typed. */
export function SinceField(props: {
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  help?: boolean
}) {
  const id = useId()
  const future = isFuture(props.value)
  return (
    <Field className="sm:max-w-column">
      <FieldLabel htmlFor={id}>{i18n.t('connectors:since.label')}</FieldLabel>
      <Input
        id={id}
        type="date"
        disabled={props.disabled}
        aria-invalid={future || undefined}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
      <FieldError>{future ? i18n.t('connectors:since.future') : ''}</FieldError>
      {!future && props.help !== false && (
        <p className="text-text-2">
          {props.value === ''
            ? i18n.t('connectors:since.helpEmpty')
            : i18n.t('connectors:since.helpSet')}
        </p>
      )}
    </Field>
  )
}
