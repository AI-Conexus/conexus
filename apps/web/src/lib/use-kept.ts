import { same } from '@conexus/contracts'
import { useState } from 'react'

export type Kept<T> = Readonly<{ item: T; gone: boolean }>

/** What stands, with every item seen before that left it, each where it was, as last seen. */
function keptOf<T>(
  seen: readonly Kept<T>[],
  now: readonly T[],
  keyOf: (item: T) => string,
): Kept<T>[] {
  const kept: Kept<T>[] = now.map((item) => ({ item, gone: false }))
  const standing = new Set(now.map(keyOf))
  let after = 0
  for (const { item } of seen) {
    const at = kept.findIndex((one) => keyOf(one.item) === keyOf(item))
    if (standing.has(keyOf(item))) after = at + 1
    else {
      kept.splice(after, 0, { item, gone: true })
      after += 1
    }
  }
  return kept
}

/**
 * The items a screen has shown (card #2426). One that leaves stays mounted, marked `gone`, so the
 * draft a person holds on it is still there to say so; with no draft it shows nothing. A new read
 * alone never throws away what someone typed.
 */
export function useKept<T>(items: readonly T[], keyOf: (item: T) => string): readonly Kept<T>[] {
  const [seen, setSeen] = useState<readonly Kept<T>[]>([])
  const kept = keptOf(seen, items, keyOf)
  if (!same(kept, seen)) setSeen(kept)
  return kept
}
