import type { AppAccessList, PersonId } from '@conexus/hub-api'
import { useState } from 'react'

/**
 * The refused change of each person, held above their rows: it is refused when someone else removed
 * the person, and the read that follows takes the row away. `withoutRow` are those to say apart.
 */
export function useRefusedChanges(people: AppAccessList['people'] | undefined) {
  const [refused, setRefused] = useState<ReadonlyMap<PersonId, Error>>(new Map())
  return {
    of: (personId: PersonId): Error | null => refused.get(personId) ?? null,
    keep: (personId: PersonId, error: Error | null): void =>
      setRefused((current) => {
        const next = new Map(current)
        if (error === null) next.delete(personId)
        else next.set(personId, error)
        return next
      }),
    withoutRow: [...refused].filter(
      ([personId]) => !people?.some((person) => person.personId === personId),
    ),
  }
}
