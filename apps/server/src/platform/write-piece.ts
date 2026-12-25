// Which part of the common piece of an edit (card #2350) a route's contract asks for: the types its
// handler sees and what `register` opens for it.
import type { EditOperation, Operation, StateOf } from '@conexus/hub-api'
import type { z } from 'zod'
import type { Compared, Edit, OnlyAt } from './edit.ts'
import { openEdit, openOnlyAt } from './edit-open.ts'

type ActsOnlyAt = { write: { kind: 'command'; onlyAt: string } }

/** An edit's `from` and `set` reach the handler as `edit`, which alone writes from them. */
export type BodyOf<O extends Operation> = O['input'] extends {
  body: infer S extends z.ZodType
}
  ? { body: O extends EditOperation ? Omit<z.output<S>, 'from' | 'set'> : z.output<S> }
  : unknown

export type PieceOf<O extends Operation> = O extends EditOperation
  ? { edit: Edit<StateOf<O>> }
  : O extends ActsOnlyAt
    ? { seen: OnlyAt<unknown> }
    : unknown

/** What a handler gives back: an edit or a command over a seen version answers only through the piece. */
export type Through<O extends Operation, A> = O extends EditOperation | ActsOnlyAt
  ? Promise<Compared<A>>
  : A | Promise<A>

/** What any handler gives back, before the route knows which kind served it. */
export type Returned<A> = A | Compared<A> | Promise<A | Compared<A>>

export type Pieces = {
  edit: Edit<Record<string, unknown>> | undefined
  seen: OnlyAt<unknown> | undefined
}

/** Which piece the contract sends a write through, and the body its handler sees. */
export function pieceOf({ write }: Operation, body: unknown): Pieces & { body: unknown } {
  if (write?.kind === 'edit' && write.state !== undefined) {
    const { from, set, ...address } = Object(body)
    return { body: address, edit: openEdit(write.state, { from, set }), seen: undefined }
  }
  const at = write?.kind === 'command' ? write.onlyAt : undefined
  const seen = at === undefined ? undefined : openOnlyAt(Object(body)[at])
  return { body, edit: undefined, seen }
}
