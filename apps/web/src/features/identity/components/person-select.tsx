import { PersonId } from '@conexus/contracts'
import { useTranslation } from 'react-i18next'
import type { FieldName } from '../../../components/ui/select.tsx'
import { ChoiceSelect } from '../../../components/ui/select.tsx'

/** The choice of one of the company's people by name: a group's, a Projeto's and its app's list. */
export function PersonSelect({
  people,
  value,
  onChange,
  className,
  ...name
}: FieldName & {
  people: readonly { personId: PersonId; name: string }[]
  value: PersonId | null
  onChange: (person: PersonId | null) => void
  className?: string
}) {
  const { t } = useTranslation('identity')
  return (
    <ChoiceSelect
      {...name}
      placeholder={t('choosePerson')}
      value={value ?? ''}
      items={people.map((person) => ({ value: person.personId, label: person.name }))}
      onValueChange={(next) => onChange(next === null ? null : PersonId.parse(next))}
      className={className ?? 'w-full md:w-64'}
    />
  )
}
