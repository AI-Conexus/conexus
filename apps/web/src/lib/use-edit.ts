import type { EditOperation, PlaceOf, StateOf } from '@conexus/contracts'
import { same } from '@conexus/contracts'
import type { MutationKey } from '@tanstack/react-query'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { z } from 'zod'
import type { Changes, EditVariables } from './hub.ts'
import { HubFailure } from './hub.ts'

/** The parts a person has touched: what they saw at the first change, and what they want. */
type Draft<S> = Readonly<{ seen: Partial<S>; set: Partial<S> }>

type Now<S> = Readonly<{ operation: EditOperation; now: S }>

function empty<S>(): Draft<S> {
  return { seen: {}, set: {} }
}

/** Equal as the contract keeps the part: the order of a `setOf` does not count. */
function alike(operation: EditOperation, part: PropertyKey, a: unknown, b: unknown): boolean {
  const schema = operation.write.state.shape[String(part)]
  function kept(value: unknown): unknown {
    const parsed = schema === undefined ? undefined : z.safeParse(schema, value)
    return parsed?.success ? parsed.data : value
  }
  return same(kept(a), kept(b))
}

function without<S>(draft: Draft<S>, part: keyof S): Draft<S> {
  const seen = { ...draft.seen }
  const set = { ...draft.set }
  delete seen[part]
  delete set[part]
  return { seen, set }
}

function touched<S, K extends keyof S>(on: Now<S>, draft: Draft<S>, part: K, next: S[K]): Draft<S> {
  const first = part in draft.set ? draft.seen[part] : on.now[part]
  if (alike(on.operation, part, first, next)) return without(draft, part)
  const seen: Partial<S> = { ...draft.seen }
  const set: Partial<S> = { ...draft.set }
  seen[part] = first
  set[part] = next
  return { seen, set }
}

/** After a save: what was changed again while it ran stays, seen as it was just saved. */
function settled<S>(operation: EditOperation, draft: Draft<S>, saved: Partial<S>): Draft<S> {
  let kept = draft
  for (const part in saved) {
    if (!(part in kept.set)) continue
    if (alike(operation, part, kept.set[part], saved[part])) kept = without(kept, part)
    else {
      const seen: Partial<S> = { ...kept.seen }
      seen[part] = saved[part]
      kept = { seen, set: kept.set }
    }
  }
  return kept
}

/** Only the parts someone else did not change. */
function reopened<S>(on: Now<S>, draft: Draft<S>): Draft<S> {
  let kept = draft
  for (const part in draft.set) {
    if (!alike(on.operation, part, draft.seen[part], on.now[part])) kept = without(kept, part)
  }
  return kept
}

function changesOf<S>(operation: EditOperation, draft: Draft<S>): Draft<S> | undefined {
  let changes = draft
  for (const part in draft.set) {
    if (alike(operation, part, draft.seen[part], draft.set[part])) changes = without(changes, part)
  }
  return Object.keys(changes.set).length === 0 ? undefined : changes
}

/** The one place a body gets the mark of `Changes`: what a person changed, with what they saw. */
function variablesOf<O extends EditOperation>(
  place: PlaceOf<O>,
  { seen, set }: Draft<StateOf<O>>,
): EditVariables<O> {
  const body = { ...Object(place).body, from: seen, set }
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: the mark exists only in types, and this is its one maker
  return { ...Object(place), body } as EditVariables<O>
}

/**
 * What a screen that writes on the click sends, with no draft of its own: the parts of `wanted`
 * that differ from `opened`, what it showed. None: nothing to send.
 */
export function changesBetween<S extends object>(opened: S, wanted: S): Changes<S> | undefined {
  const from: Partial<S> = {}
  const set: Partial<S> = {}
  for (const part in wanted) {
    if (same(opened[part], wanted[part])) continue
    from[part] = opened[part]
    set[part] = wanted[part]
  }
  if (Object.keys(set).length === 0) return undefined
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: the mark exists only in types, and this file makes it
  return { from, set } as Changes<S>
}

/** For a screen that shows `write.error`: a Hub failure is there already, anything else rises. */
export function shownOnScreen(error: unknown): void {
  if (!(error instanceof HubFailure)) throw error
}

/** A target that left says what a changed one says (card #2426): to the person it is one event. */
export const GONE = new HubFailure('WRITE_STALE')

function isStale(error: unknown): boolean {
  return error instanceof HubFailure && error.code === 'WRITE_STALE'
}

/**
 * What a person edits of something read, and its save (code C38, card #2350). `now` is what stands;
 * `value` is `now` with their changes over it. The first change of a part keeps what they saw, so a
 * later read neither moves `from` nor erases their choice, and `save` sends only those parts. A
 * refusal for a change of someone else keeps what they chose and turns `changed` on.
 * `place` is `undefined` while there is nothing yet to write to. `there` is `false` once what was
 * being edited is no longer on screen: a draft then turns `gone` on, and `changed` with it, so the
 * screen calls this above the choice of what it shows (card #2426).
 */
export function useEdit<O extends EditOperation, Saved>(
  operation: O,
  options: Readonly<{
    mutationKey: MutationKey
    mutationFn: (variables: EditVariables<O>) => Promise<Saved>
    /** Runs before the read that follows a write, even once the screen that wrote is gone. */
    onError?: (error: Error) => void
  }>,
  place: PlaceOf<O> | undefined,
  now: StateOf<O>,
  there = true,
) {
  type S = StateOf<O>
  const [draft, setDraft] = useState<Draft<S>>(empty)
  const write = useMutation(options)
  const on = { operation, now }
  const dirty = Object.keys(draft.set).length > 0
  // A save of this screen that empties the target is still running: it is not gone by another.
  const gone = !there && dirty && !write.isPending

  /** `true` once the Hub took the parts; `false` with nothing to send or a change of someone else. */
  async function send(changes: Draft<S> | undefined): Promise<boolean> {
    if (place === undefined || changes === undefined) return false
    try {
      await write.mutateAsync(variablesOf<O>(place, changes))
    } catch (error) {
      if (isStale(error)) return false
      throw error
    }
    setDraft((current) => settled(operation, current, changes.set))
    return true
  }

  return {
    value: { ...now, ...draft.set },
    seen: <K extends keyof S>(part: K): S[K] =>
      part in draft.set ? { ...now, ...draft.seen }[part] : now[part],
    set: <K extends keyof S>(part: K, next: S[K]): void =>
      setDraft((current) => touched<S, K>(on, current, part, next)),
    dirty,
    gone,
    changed: gone || isStale(write.error),
    /** What `changed` says: the Hub's refusal, or the same words for a target that left. */
    refused: gone ? GONE : write.error,
    /** "Ver como está agora": drops only the parts someone else changed, all of them once gone. */
    reopen: (): void => {
      setDraft((current) => (there ? reopened(on, current) : empty<S>()))
      write.reset()
    },
    clear: (): void => {
      setDraft(empty)
      write.reset()
    },
    save: (): Promise<boolean> => send(changesOf(operation, draft)),
    /** For a control that saves on the click: refused or not, it goes back to what stands. */
    pick: async <K extends keyof S>(part: K, next: S[K]): Promise<boolean> => {
      const picked = touched<S, K>(on, empty(), part, next)
      setDraft((current) => touched<S, K>(on, current, part, next))
      try {
        return await send(changesOf(operation, picked))
      } finally {
        setDraft((current) => without(current, part))
      }
    },
    write,
  }
}
