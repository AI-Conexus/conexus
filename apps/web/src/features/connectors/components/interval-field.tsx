import type { LakeInterval } from '@conexus/contracts'
import { useTranslation } from 'react-i18next'
import { Field } from '../../../components/ui/field.tsx'
import { ChoiceSelect } from '../../../components/ui/select.tsx'
import { intervalItems } from '../utils/lake-run-sentences.ts'

/** The interval of the rounds, chosen from the seven the Hub accepts. */
export function IntervalField(props: {
  value: LakeInterval
  onChange: (next: LakeInterval) => void
  children?: React.ReactNode
}) {
  const { t } = useTranslation('connectors')
  return (
    <Field>
      <span className="font-body text-label text-text">{t('when.interval')}</span>
      <ChoiceSelect
        label={t('when.interval')}
        value={props.value}
        items={intervalItems()}
        onValueChange={(next) => {
          const chosen = intervalItems().find((one) => one.value === next)
          if (chosen) props.onChange(chosen.value)
        }}
        className="w-full sm:w-48"
      />
      {props.children}
    </Field>
  )
}
