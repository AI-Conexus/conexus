import { z } from 'zod'

/**
 * What a write says it does about another person's change (code C38, card #2350). `read`: a POST
 * that only asks. `command`: it replaces nothing anyone read; `again` says why a repeat may act
 * again, `onlyAt` names the body field holding the version its author saw, `reason` says why a PUT
 * or PATCH with a body is not an edit. `edit`: it replaces something read; `state` are its parts and
 * the body is `edit()`'s. `last-writer-wins`: chosen, with the reason.
 */
export type WriteKind =
  | { kind: 'read' }
  | { kind: 'command'; again?: string; onlyAt?: string; reason?: string }
  | { kind: 'edit'; state?: z.ZodObject }
  | { kind: 'last-writer-wins'; reason: string }

/** Edits that still compare in their own handler, with no `state`, until U2 moves them (card #2350). */
export const EDITS_NOT_ON_THE_PIECE = ['setConnectionAccess', 'setLakeAccess'] as const
export type EditNotOnThePiece = (typeof EDITS_NOT_ON_THE_PIECE)[number]

declare const EDIT_BODY: unique symbol
type MadeByEdit = { readonly [EDIT_BODY]: true }

/** A list whose order does not count: a repeat is refused, and it is kept sorted by its key. */
export function setOf<Item extends z.ZodType>(
  item: Item,
  keyOf: (value: z.output<Item>) => string,
) {
  return z
    .array(item)
    .refine((all) => new Set(all.map(keyOf)).size === all.length, 'DUPLICATE')
    .overwrite((all) => all.toSorted((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1)))
}

function ordered(value: unknown): string | undefined {
  return JSON.stringify(value, (_, each: unknown) =>
    each !== null && typeof each === 'object' && !Array.isArray(each)
      ? Object.fromEntries(Object.entries(each).toSorted(([a], [b]) => (a < b ? -1 : 1)))
      : each,
  )
}

/** Equal as JSON, whatever the order of an object's keys. */
export function same(a: unknown, b: unknown): boolean {
  return ordered(a) === ordered(b)
}

function sameParts(body: object): boolean {
  const { from, set }: { from: object; set: object } = Object(body)
  const parts = Object.keys(set)
  return (
    parts.length > 0 &&
    parts.length === Object.keys(from).length &&
    parts.every((part) => part in from)
  )
}

/**
 * The body of a write made from what its author saw (code C38): `from` and `set` name the same parts
 * of `state`, and only the parts this write changes. `address` says what is written.
 */
export function editBody<Shape extends z.ZodRawShape, Address extends z.ZodRawShape>(
  state: z.ZodObject<Shape>,
  address: Address,
) {
  const parts = state.partial().strict()
  return z.strictObject({ ...address, from: parts, set: parts }).refine(sameParts)
}

/**
 * An edit of `state`: what it declares and the body it takes. A part is what a person decides
 * together.
 */
export function edit<
  Shape extends z.ZodRawShape,
  Params extends z.ZodType,
  Address extends z.ZodRawShape = Record<never, never>,
>(state: z.ZodObject<Shape>, at: Readonly<{ params: Params; address?: Address }>) {
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: with no address there is nothing to spread, and `Address` is then empty
  const address = at.address as Address
  const body = editBody(state, address)
  return {
    write: { kind: 'edit', state } as const,
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: the brand exists only in types, and `edit` is its one maker
    input: { params: at.params, body: body as typeof body & MadeByEdit },
  }
}

export type StateOf<O> = O extends { write: { state: infer S extends z.ZodType } }
  ? z.output<S>
  : never

type BodyIn<O> = O extends { input: { body: z.ZodType<unknown, infer In> } } ? In : never
type ParamsIn<O> = O extends { input: { params: infer P extends z.ZodType } } ? z.input<P> : never
type AddressIn<O> = Omit<BodyIn<O>, 'from' | 'set'>

/** Where an edit is written: its address parameters and, when its body names more, those fields. */
export type PlaceOf<O> = { params: ParamsIn<O> } & (keyof AddressIn<O> extends never
  ? unknown
  : { body: AddressIn<O> })

type Refused<Why extends string> = { readonly refused: Why }

type CheckedEdit<O> = O extends { attemptKey: true }
  ? Refused<'an edit repeats safely, so it takes no attempt key'>
  : O extends { id: EditNotOnThePiece }
    ? unknown
    : O extends { input: { body: MadeByEdit } }
      ? O extends { write: { state: z.ZodObject } }
        ? unknown
        : Refused<'an edit declares its state'>
      : Refused<'the body of an edit is the one edit() makes'>

type ReplacesWithReason<O, W> = O extends { method: 'PUT' | 'PATCH'; input: { body: z.ZodType } }
  ? W extends { reason: infer R }
    ? R extends ''
      ? Refused<'a reason says something'>
      : unknown
    : Refused<'a PUT or PATCH with a body is an edit, or says why it is not'>
  : unknown

type NamesBodyField<O, W> = W extends { onlyAt: infer K }
  ? O extends { input: { body: z.ZodType } }
    ? K extends keyof BodyIn<O>
      ? ReplacesWithReason<O, W>
      : Refused<'onlyAt names a field of the body'>
    : Refused<'onlyAt names a field of the body'>
  : ReplacesWithReason<O, W>

type CheckedCommand<O, W> = O extends { attemptKey: true }
  ? W extends { again: string }
    ? Refused<'a write with an attempt key never acts again'>
    : NamesBodyField<O, W>
  : NamesBodyField<O, W>

/** What `defineOperation` refuses at compile time; `unknown` when the declaration holds. */
export type CheckedWrite<O> = O extends { write: infer W }
  ? O extends { method: 'GET' }
    ? Refused<'a GET writes nothing'>
    : W extends { kind: 'edit' }
      ? CheckedEdit<O>
      : W extends { kind: 'command' }
        ? CheckedCommand<O, W>
        : W extends { kind: 'last-writer-wins'; reason: '' }
          ? Refused<'a reason says something'>
          : unknown
  : unknown
