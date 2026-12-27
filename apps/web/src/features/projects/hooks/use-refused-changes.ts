import type { AppAccessList, PersonId } from '@conexus/contracts'
import { useState } from 'react'

type Person = AppAccessList['people'][number]
type Refused = { error: Error; at: number }
type Row =
  | { personId: PersonId; person: Person }
  | { personId: PersonId; person: null; error: Error }

/**
 * The refused change of each person, held outside their row: it is refused when someone else removed
 * the person, and the read that follows takes the row away. `rows` then has the refusal in its place.
 */
export function useRefusedChanges(people: readonly Person[] = []) {
  const [refused, setRefused] = useState<ReadonlyMap<PersonId, Refused>>(new Map())
  const rows: Row[] = people.map((person) => ({ personId: person.personId, person }))
  for (const [personId, { error, at }] of refused) {
    if (!rows.some((row) => row.personId === personId)) {
      rows.splice(at, 0, { personId, person: null, error })
    }
  }
  return {
    rows,
    of: (personId: PersonId): Error | null => refused.get(personId)?.error ?? null,
    keep: (personId: PersonId, error: Error | null): void =>
      setRefused((current) => {
        const next = new Map(current)
        const at = people.findIndex((person) => person.personId === personId)
        if (error === null) next.delete(personId)
        else next.set(personId, { error, at: Math.max(at, 0) })
        return next
      }),
  }
}
