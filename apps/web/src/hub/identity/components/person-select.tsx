import { PersonId } from '@conexus/hub-api'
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
  return (
    <ChoiceSelect
      {...name}
      placeholder="Escolha uma pessoa"
      value={value ?? ''}
      items={people.map((person) => ({ value: person.personId, label: person.name }))}
      onValueChange={(next) => onChange(next === null ? null : PersonId.parse(next))}
      className={className ?? 'w-full md:w-64'}
    />
  )
}
