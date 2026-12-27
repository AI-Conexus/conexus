import type { LakeFullRead } from '@conexus/contracts'
import { useTranslation } from 'react-i18next'
import { Field } from '../../../components/ui/field.tsx'
import { ChoiceSelect } from '../../../components/ui/select.tsx'
import { weekdayAndHour } from '../../../platform/dates.ts'
import { fullReadItems } from '../utils/lake-run-sentences.ts'

/** When the next whole read comes, or that nothing runs by itself; nothing when it is not known. */
export function FullReadLine(props: { manual: boolean; next: string | null }) {
  const { t } = useTranslation('connectors')
  if (props.manual) return <p className="text-text-2">{t('fullRead.manual')}</p>
  if (props.next === null) return null
  return (
    <p className="text-text-2 tabular-nums">
      {t('fullRead.next', { when: weekdayAndHour(props.next) })}
    </p>
  )
}

/** "Leitura inteira": every Sunday before dawn, or off. */
export function FullReadField(props: {
  value: LakeFullRead
  onChange: (next: LakeFullRead) => void
  children?: React.ReactNode
}) {
  const { t } = useTranslation('connectors')
  return (
    <Field>
      <span className="font-body text-label text-text">{t('fullRead.label')}</span>
      <ChoiceSelect
        label={t('fullRead.label')}
        value={props.value}
        items={fullReadItems()}
        onValueChange={(next) => {
          const chosen = fullReadItems().find((one) => one.value === next)
          if (chosen) props.onChange(chosen.value)
        }}
        className="w-full sm:w-64"
      />
      {props.children}
    </Field>
  )
}
