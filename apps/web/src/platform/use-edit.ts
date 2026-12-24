import type { CallVariables } from '@conexus/client'
import { HubFailure } from '@conexus/client'
import type { EditOperation, PlaceOf, StateOf } from '@conexus/hub-api'
import { same } from '@conexus/hub-api'
import type { MutationKey } from '@tanstack/react-query'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { z } from 'zod'

declare const CHANGES: unique symbol
/** The parts a person changed, each with what they saw (code C38). Only this file makes one. */
export type Changes<S> = Readonly<{ from: Partial<S>; set: Partial<S> }> &
  Readonly<{ [CHANGES]: true }>

/** What a write of an edit is called with: a body that carries the mark of `Changes`. */
export type EditVariables<O extends EditOperation> = CallVariables<O> &
  Readonly<{ body: Changes<StateOf<O>> }>

type Touched<S> = Readonly<{ [K in keyof S]?: Readonly<{ seen: S[K]; value: S[K] }> }>

/** Equal as the contract keeps the part: the order of a `setOf` does not count. */
function alike(operation: EditOperation, part: PropertyKey, a: unknown, b: unknown): boolean {
  const schema = operation.write.state.shape[part as string]
  function kept(value: unknown): unknown {
    const parsed = schema === undefined ? undefined : z.safeParse(schema, value)
    return parsed?.success ? parsed.data : value
  }
  return same(kept(a), kept(b))
}

function changesBetween<O extends EditOperation>(
  operation: O,
  opened: Partial<StateOf<O>>,
  wanted: Partial<StateOf<O>>,
): Changes<StateOf<O>> | undefined {
  const parts = (Object.keys(wanted) as (keyof StateOf<O>)[]).filter(
    (part) => !alike(operation, part, opened[part], wanted[part]),
  )
  if (parts.length === 0) return undefined
  const only = (all: Partial<StateOf<O>>) =>
    Object.fromEntries(parts.map((part) => [part, all[part]])) as Partial<StateOf<O>>
  return { from: only(opened), set: only(wanted) } as Changes<StateOf<O>>
}

function each<S>(touched: Touched<S>, side: 'seen' | 'value'): Partial<S> {
  const entries = Object.entries(touched as Record<string, { seen: unknown; value: unknown }>)
  return Object.fromEntries(entries.map(([part, held]) => [part, held[side]])) as Partial<S>
}

function without<S>(touched: Touched<S>, part: keyof S): Touched<S> {
  const { [part]: _, ...others } = touched
  return others as Touched<S>
}

function isStale(error: unknown): boolean {
  return error instanceof HubFailure && error.code === 'WRITE_STALE'
}

/**
 * What a person edits of something read, and its save (code C38, card #2350). `now` is what stands;
 * `value` is `now` with their changes over it. The first change of a part keeps what they saw, so a
 * later read neither moves `from` nor erases their choice, and `save` sends only those parts. A
 * refusal for a change of someone else keeps what they chose and turns `changed` on.
 * `place` is `undefined` while there is nothing yet to write to.
 */
export function useEdit<O extends EditOperation, Saved>(
  operation: O,
  options: Readonly<{
    mutationKey: MutationKey
    mutationFn: (variables: EditVariables<O>) => Promise<Saved>
  }>,
  place: PlaceOf<O> | undefined,
  now: StateOf<O>,
) {
  type S = StateOf<O>
  const [touched, setTouched] = useState<Touched<S>>({} as Touched<S>)
  const write = useMutation(options)
  const value: S = { ...(now as object), ...each(touched, 'value') } as S

  function seen<K extends keyof S>(part: K): S[K] {
    const held = touched[part]
    return held === undefined ? now[part] : held.seen
  }

  function set<K extends keyof S>(part: K, next: S[K]): void {
    setTouched((current) => {
      const held = current[part]
      const first = held === undefined ? now[part] : held.seen
      return alike(operation, part, first, next)
        ? without(current, part)
        : { ...current, [part]: { seen: first, value: next } }
    })
  }

  function clear(): void {
    setTouched({} as Touched<S>)
    write.reset()
  }

  /** "Ver como está agora": drops only the parts someone else changed. */
  function reopen(): void {
    setTouched((current) => {
      let kept = current
      for (const part of Object.keys(current) as (keyof S)[]) {
        const held = current[part]
        if (held !== undefined && !alike(operation, part, held.seen, now[part])) {
          kept = without(kept, part)
        }
      }
      return kept
    })
    write.reset()
  }

  /** `true` once the Hub took the parts; `false` with nothing to send or a change of someone else. */
  async function send(changes: Changes<S> | undefined): Promise<boolean> {
    if (place === undefined || changes === undefined) return false
    const address = 'body' in place ? (place.body as object) : {}
    const variables = { ...place, body: { ...address, ...changes } } as unknown as EditVariables<O>
    try {
      await write.mutateAsync(variables)
    } catch (error) {
      if (isStale(error)) return false
      throw error
    }
    return true
  }

  async function save(): Promise<boolean> {
    const changes = changesBetween(operation, each(touched, 'seen'), each(touched, 'value'))
    if (!(await send(changes)) || changes === undefined) return false
    // What was changed again while the save ran stays, seen as it was just saved.
    setTouched((current) => {
      let kept = current
      for (const part of Object.keys(changes.set) as (keyof S)[]) {
        const held = kept[part]
        const sent = changes.set[part] as S[typeof part]
        if (held === undefined) continue
        kept = alike(operation, part, held.value, sent)
          ? without(kept, part)
          : { ...kept, [part]: { seen: sent, value: held.value } }
      }
      return kept
    })
    return true
  }

  /** For a control that saves on the click: refused or not, it goes back to what stands. */
  async function pick<K extends keyof S>(part: K, next: S[K]): Promise<boolean> {
    const changes = changesBetween(
      operation,
      { [part]: now[part] } as unknown as Partial<S>,
      { [part]: next } as unknown as Partial<S>,
    )
    if (changes === undefined) return false
    setTouched((current) => ({ ...current, [part]: { seen: now[part], value: next } }))
    try {
      return await send(changes)
    } finally {
      setTouched((current) => without(current, part))
    }
  }

  return {
    value,
    seen,
    set,
    dirty: Object.keys(touched).length > 0,
    changed: isStale(write.error),
    reopen,
    clear,
    save,
    pick,
    write,
  }
}
