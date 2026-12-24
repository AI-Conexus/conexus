// The write of what a person edited (code C38, card #2350). This file owns it: it opens the
// transaction, takes the lock, reads what stands, compares it with what the author saw, checks the
// summed state and only then calls the resource's write, the way Kubernetes' `rest/update.go` owns
// an update and a resource only declares. A handler cannot answer without it (`Compared`), and a
// writer that takes `EditTx` runs nowhere else.
import { same } from '@conexus/hub-api'
import type { z } from 'zod'
import type { CommandTx } from './database.ts'
import { Failure } from './failure.ts'

declare const COMPARED: unique symbol
/** What the handler of an edit answers: only this file makes one. */
export type Compared<R> = { readonly answer: R; readonly [COMPARED]: true }

declare const EDITING: unique symbol
/** The transaction an edit writes in: only `commit` hands one out. */
export type EditTx = CommandTx & { readonly [EDITING]: true }

/** The transaction the command already runs in (`commandAs`, `libraryCommand`), as a function. */
export type Open = <T>(work: (tx: CommandTx) => Promise<T>) => Promise<T>

type Lock = (tx: CommandTx) => Promise<unknown>

type Looked<S> = Readonly<{
  /** The lock every other writer of those rows takes. */
  lock: Lock
  read: (tx: CommandTx) => Promise<S>
  /** The one form compared: the read, what the author saw and what the author wants go through it. */
  canonical: (parts: Partial<S>) => Partial<S>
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
  return { answer } as Compared<R>
}

/** Answers with more than the write gave, after its transaction. */
export async function then<A, B>(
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
export function noRule(): void {}

function weigh<S extends object>(read: S, sent: Sent<S>, canonical: Looked<S>['canonical']) {
  const now = { ...read, ...canonical(read) }
  const from = canonical(sent.from)
  const set = canonical(sent.set)
  const pending = (Object.keys(set) as (keyof S)[]).filter((part) => !same(set[part], now[part]))
  if (pending.some((part) => !same(from[part], now[part]))) throw new Failure('WRITE_STALE')
  const changed = Object.fromEntries(pending.map((part) => [part, set[part]])) as Partial<S>
  return { now, changed, next: { ...now, ...changed }, already: pending.length === 0 }
}

export function openEdit<S extends object>(state: z.ZodType<S>, sent: Sent<S>): Edit<S> {
  async function looked(tx: CommandTx, on: Looked<S>) {
    return weigh(state.parse(await on.read(tx)), sent, on.canonical)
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
      return compared(await on.write(tx as EditTx, next, now, changed))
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
      return compared(await on.write(tx as EditTx))
    })
  }
  return Object.freeze({ commit })
}
