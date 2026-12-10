import type { LakeFullRead } from '@conexus/hub-api'
import { Field } from '../../../components/ui/field.tsx'
import { ChoiceSelect } from '../../../components/ui/select.tsx'
import { weekdayAndHour } from '../../../platform/dates.ts'
import { FULL_READ, FULL_READ_MANUAL, nextFullText } from '../lake-text.ts'
import { FULL_READ_ITEMS } from '../lake-words.ts'

/** When the next whole read comes, or that nothing runs by itself; nothing when it is not known. */
export function FullReadLine(props: { manual: boolean; next: string | null }) {
  if (props.manual) return <p className="text-text-2">{FULL_READ_MANUAL}</p>
  if (props.next === null) return null
  return <p className="text-text-2 tabular-nums">{nextFullText(weekdayAndHour(props.next))}</p>
}

/** "Leitura inteira": every Sunday before dawn, or off. */
export function FullReadField(props: {
  value: LakeFullRead
  onChange: (next: LakeFullRead) => void
  children?: React.ReactNode
}) {
  return (
    <Field>
      <span className="font-body text-label text-text">{FULL_READ}</span>
      <ChoiceSelect
        label={FULL_READ}
        value={props.value}
        items={FULL_READ_ITEMS}
        onValueChange={(next) => {
          const chosen = FULL_READ_ITEMS.find((one) => one.value === next)
          if (chosen) props.onChange(chosen.value)
        }}
        className="w-full sm:w-64"
      />
      {props.children}
    </Field>
  )
}
