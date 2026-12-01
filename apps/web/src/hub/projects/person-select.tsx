import type { PersonId } from '@conexus/hub-api'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.tsx'

/** The choice of one of the company's people by name, for a Projeto and for its app's list. */
export function PersonSelect(props: {
  id?: string
  people: readonly { personId: PersonId; name: string }[]
  value: PersonId | null
  onChange: (person: PersonId | null) => void
  className?: string
}) {
  const items = props.people.map((person) => ({ value: person.personId, label: person.name }))
  return (
    <Select id={props.id} value={props.value} onValueChange={props.onChange} items={items}>
      <SelectTrigger
        aria-label={props.id === undefined ? 'Pessoa' : undefined}
        className={props.className ?? 'w-full md:w-64'}
      >
        <SelectValue placeholder="Escolha uma pessoa" />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
