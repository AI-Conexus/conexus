// The write of what a person edited (code C38, card #2350). This file owns it: it opens the
// transaction, takes the lock, reads what stands, compares it with what the author saw, checks the
// summed state and only then calls the resource's write, the way Kubernetes' registry store owns an
// update and a resource only declares. A handler cannot answer without it (`Compared`), and a writer
// that takes `EditTx` runs nowhere else. A resource imports from edit.ts: who opens the piece is
// held by dependency-cruiser, so no resource states for itself what its author saw.
import { same } from '@conexus/contracts'
import type { z } from 'zod'
import type { CommandTx } from '../database/database.ts'
import { Failure } from '../failure.ts'

/** Not exported: its private field leaves this file as the only maker of a `Compared`. */
class Answered<R> {
  readonly #answer: R
  constructor(answer: R) {
    this.#answer = answer
  }
  get answer(): R {
    return this.#answer
  }
}
/** What the handler of an edit answers. */
export type Compared<R> = Answered<R>

declare const EDITING: unique symbol
/** The transaction an edit writes in: only `commit` hands one out. */
export type EditTx = CommandTx & { readonly [EDITING]: true }

/** The transaction the command already runs in (`commandAs`, `libraryCommand`), as a function. */
export type Open = <T>(work: (tx: CommandTx) => Promise<T>) => Promise<T>

type Lock = (tx: CommandTx) => Promise<unknown>

type Looked<S> = Readonly<{
  /** The lock every other writer of those rows takes. */
  lock: Lock
  /** `undefined`: the target left since the author saw it (card #2426). */
  read: (tx: CommandTx) => Promise<S | undefined>
  /**
   * The one form compared: the read, what the author saw and what the author wants go through it,
   * each judged against what stands. It may leave out only what stands as sent.
   */
  canonical: (parts: Partial<S>, stands: S) => Partial<S>
}>

/** The parts the author changed, as seen and as wanted. */
export type Sent<S> = Readonly<{ from: Partial<S>; set: Partial<S> }>

type Writes<S, R> = Looked<S> &
  Readonly<{
    /** The rules between parts, on the state the write would leave. */
    valid: (next: S, changed: Partial<S>) => void
    write: (tx: EditTx, next: S, previous: S, changed: Partial<S>) => Promise<R>
    /** What to answer when every wanted part already stands, so a repeat succeeds. */
    already: (tx: CommandTx, now: S) => Promise<R>
  }>

export type Edit<S> = Readonly<{
  /** The request's parts, to read: only `commit` writes from them. */
  sent: Sent<S>
  /**
   * Compares and writes nothing, for work to do before the write that no transaction may hold. It
   * takes no lock: `commit` compares again under it.
   */
  check(open: Open, on: Looked<S>): Promise<{ next: S; already: boolean }>
  commit<R>(open: Open, on: Writes<S, R>): Promise<Compared<R>>
}>

type Acts<V, R> = Readonly<{
  lock: Lock
  current: (tx: CommandTx) => Promise<V>
  /** Answers when the command already acted: it ends there. */
  already: (tx: CommandTx) => Promise<R | undefined>
  write: (tx: EditTx) => Promise<R>
}>

/** A command that acts only over the version its author saw, such as an approval. */
export type OnlyAt<V> = Readonly<{
  commit<R>(open: Open, on: Acts<V, R>): Promise<Compared<R>>
}>

function compared<R>(answer: R): Compared<R> {
  return new Answered(answer)
}

/** The answer a handler gave, through the piece or not. */
export function answerOf<A>(handled: A | Compared<A>): A {
  return handled instanceof Answered ? handled.answer : handled
}

function editing(tx: CommandTx): EditTx {
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: the brand exists only in types, and this is its one maker
  return tx as EditTx
}

/** Answers with more than the write gave, after its transaction. */
export async function answering<A, B>(
  done: Compared<A>,
  answer: (written: A) => B | Promise<B>,
): Promise<Compared<B>> {
  return compared(await answer(done.answer))
}

/** `canonical` of a command that changes nothing in the parts. */
export function asSent<T>(parts: T): T {
  return parts
}

/** `valid` of a command with no rule between parts. */
export function noRule(): void {
  // Nothing to check.
}

function weigh<S extends object>(read: S, sent: Sent<S>, canonical: Looked<S>['canonical']) {
  const now = { ...read, ...canonical(read, read) }
  const from = canonical(sent.from, read)
  const set = canonical(sent.set, read)
  const changed: Partial<S> = {}
  let already = true
  for (const part in set) {
    if (same(set[part], now[part])) continue
    if (!same(from[part], now[part])) throw new Failure('WRITE_STALE')
    changed[part] = set[part]
    already = false
  }
  return { now, changed, next: { ...now, ...changed }, already }
}

export function openEdit<S extends object>(state: z.ZodType<S>, sent: Sent<S>): Edit<S> {
  async function looked(tx: CommandTx, on: Looked<S>) {
    const read = await on.read(tx)
    if (read === undefined) throw new Failure('WRITE_STALE')
    return weigh(state.parse(read), sent, on.canonical)
  }
  function check(open: Open, on: Looked<S>) {
    return open(async (tx) => {
      const { next, already } = await looked(tx, on)
      return { next, already }
    })
  }
  function commit<R>(open: Open, on: Writes<S, R>) {
    return open(async (tx) => {
      await on.lock(tx)
      const { now, changed, next, already } = await looked(tx, on)
      if (already) return compared(await on.already(tx, now))
      on.valid(next, changed)
      return compared(await on.write(editing(tx), next, now, changed))
    })
  }
  return Object.freeze({ sent, check, commit })
}

export function openOnlyAt<V>(seen: V): OnlyAt<V> {
  function commit<R>(open: Open, on: Acts<V, R>) {
    return open(async (tx) => {
      await on.lock(tx)
      const done = await on.already(tx)
      if (done !== undefined) return compared(done)
      if (!same(await on.current(tx), seen)) throw new Failure('WRITE_STALE')
      return compared(await on.write(editing(tx)))
    })
  }
  return Object.freeze({ commit })
}
