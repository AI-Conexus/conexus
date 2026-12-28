import type { CallVariables, Output, RequestParts } from '@conexus/client'
import { createHubClient, failureOfProblem, HubFailure } from '@conexus/client'
import type { EditOperation, FailureCode, Operation, StateOf } from '@conexus/contracts'
import { Problem } from '@conexus/contracts'
import type { MutationKey, QueryFunctionContext, QueryKey } from '@tanstack/react-query'
import { notFound, redirect } from '@tanstack/react-router'
import type { z } from 'zod'
import type { Sentence } from './auth-failures.ts'
import { authTextOf, TOO_MANY } from './auth-failures.ts'
import { failureAction, failurePhrase } from './failure-sentence.ts'
import { i18n } from './i18n.ts'

export { failureOfProblem, HubFailure }

/**
 * The web's client of the Hub: same origin, with cookies (web W9). Made at each call: a Node test
 * imports this file's sentences where there is no `location`.
 */
function hub() {
  return createHubClient({ baseUrl: globalThis.location.origin })
}

/**
 * The failure of a library endpoint's answer, as the auth client read it: the Hub's own Problem
 * when the Hub answered in the library's place, the sentence of the library's code, 429 by its
 * status (the sentence of the screen that asked), anything else the generic failure.
 */
export function failureOfAuth(
  error: { status: number; code?: string | undefined },
  tooMany: Sentence = TOO_MANY,
): HubFailure {
  if (Problem.safeParse(error).success) return failureOfProblem(error)
  const text = error.status === 429 ? tooMany : authTextOf(error.code)
  if (text === undefined) return new HubFailure('INTERNAL_UNEXPECTED', { cause: error })
  return new HubFailure('INTERNAL_UNEXPECTED', {
    outcomeUnknown: false,
    authCode: error.code,
    text: [text.phrase, text.action].filter(Boolean).join(' '),
  })
}

type AuthResult<T> = {
  data: T | null
  error: { status: number; code?: string | undefined } | null
}

/** What a call of the auth client gives: its data, or the failure its error says; no answer is the unreachable Hub. */
export async function authData<T>(
  call: Promise<AuthResult<T>>,
  tooMany?: Sentence,
): Promise<T | null> {
  const { data, error } = await call.catch((cause: unknown) => {
    throw new HubFailure('HUB_UNREACHABLE', { cause })
  })
  if (error) throw failureOfAuth(error, tooMany)
  return data
}

type Reading = Operation & { success: { status: 200 } }

type ReadArgs<O extends Operation> = unknown extends RequestParts<O> ? [] : [RequestParts<O>]

type ReadOptions<O extends Operation> = {
  queryKey: QueryKey
  queryFn: (context: QueryFunctionContext) => Promise<Output<O>>
}

type PrefixArgs<O extends Operation> =
  RequestParts<O> extends { params: infer P } ? [params?: P] : []

/**
 * The key every read of `operation` starts with, whatever its query, or only the reads of the
 * address `params` name: for an invalidation or a removal.
 */
export function hubQueryPrefix<O extends Reading>(operation: O, ...args: PrefixArgs<O>): QueryKey {
  const [params] = args
  return params === undefined ? [operation.id] : [operation.id, { params }]
}

/** The key derives from the operation and its parameters, never written by a screen (web W11). */
export function hubQuery<O extends Reading>(operation: O, ...args: ReadArgs<O>): ReadOptions<O>
export function hubQuery(operation: Operation, ...args: [parts?: object]) {
  const [parts] = args
  return {
    queryKey: [operation.id, ...(parts === undefined ? [] : [parts])],
    queryFn: ({ signal }: QueryFunctionContext) => hub().call(operation, parts, { signal }),
  }
}

declare const CHANGES: unique symbol
/** The parts a person changed, each with what they saw (code C38). Only `use-edit.ts` makes one. */
export type Changes<S> = Readonly<{ from: Partial<S>; set: Partial<S> }> &
  Readonly<{ [CHANGES]: true }>

/** What a write of an edit is called with: a body that carries the mark of `Changes`. */
export type EditVariables<O extends EditOperation> = CallVariables<O> &
  Readonly<{ body: Changes<StateOf<O>> }>

/** An edit's body is made only from what a person changed; any other write takes the contract's. */
type Variables<O extends Operation> = CallVariables<O> &
  (O extends EditOperation ? EditVariables<O> : unknown)

type WriteOptions<O extends Operation> = {
  mutationKey: MutationKey
  mutationFn: (variables: Variables<O>) => Promise<Output<O>>
}

/** A write's deadline is the Hub's default unless its operation names a longer answer. */
export function hubMutation<O extends Operation>(
  operation: O,
  options?: { deadlineMs: number },
): WriteOptions<O> {
  return {
    mutationKey: [operation.id],
    mutationFn: (variables) =>
      hub().call(operation, variables, { deadlineMs: options?.deadlineMs }),
  }
}

/** What a person reads for a failure code: its phrase and what to do, from the failure table (V43). */
export function sentenceOfCode(code: FailureCode, person?: string, operation?: string): string {
  return [failurePhrase(code, person, operation), failureAction(code)].filter(Boolean).join(' ')
}

/** The code a person passes to support, on a failure that is ours; none on a refusal of theirs. */
export function supportLineOf(error: unknown): string | undefined {
  if (!(error instanceof HubFailure) || error.supportCode === undefined) return undefined
  return i18n.t('common:states.supportCode', { code: error.supportCode })
}

/** What a person reads for a failure: its phrase and what to do, from the failure table (V43). */
export function sentenceOf(error: unknown): string {
  if (error instanceof HubFailure && error.text !== undefined) return error.text
  return error instanceof HubFailure
    ? sentenceOfCode(error.code, error.person, error.operation)
    : sentenceOfCode('INTERNAL_UNEXPECTED')
}

/**
 * What a person reads for a failed write: the row's words when the Hub's whole answer settled it,
 * otherwise `unconfirmed`, since the Hub may have acted (code C37).
 */
export function writeFailureText(error: unknown, unconfirmed: string): string {
  return error instanceof HubFailure && !error.outcomeUnknown ? sentenceOf(error) : unconfirmed
}

/** "Não confirmamos <o quê>. <depois>": the text of a write whose end is not known (code C37, C48). */
export function unconfirmedText(what: string | undefined, next: string): string {
  return what === undefined
    ? i18n.t('unconfirmed.bare', { next })
    : i18n.t('unconfirmed.what', { what, next })
}

const NOT_FOUND_CODES: ReadonlySet<FailureCode> = new Set(['NOT_FOUND', 'CONVERSATION_NOT_FOUND'])

/**
 * A read the Hub answers 404, as nothing: an address may hold a name or, from before, an id
 * (#2136), and only a read by both says which.
 */
export async function readOrMissing<T>(read: Promise<T>): Promise<T | undefined> {
  try {
    return await read
  } catch (error) {
    if (error instanceof HubFailure && NOT_FOUND_CODES.has(error.code)) return undefined
    throw error
  }
}

/** Whether the read failed because the Hub holds no such thing for this person. */
export function isNotFound(error: unknown): boolean {
  return error instanceof HubFailure && NOT_FOUND_CODES.has(error.code)
}

/** A read the Hub answers 404 shows the route's not-found, as an id that cannot exist does. */
export async function readOrNotFound<T>(read: Promise<T>): Promise<T> {
  try {
    return await read
  } catch (error) {
    if (isNotFound(error)) throw notFound()
    throw error
  }
}

/**
 * A list read by the page tokens the address names under `pages`. A token is opaque to the web
 * (code C44), so one edited by hand is refused only by the Hub: the address drops its pages and the
 * first one is read, as any other bad search value is ignored.
 */
export async function readOrFirstPage<T>(
  read: Promise<T>,
  search: object,
  ...pages: string[]
): Promise<T> {
  try {
    return await readOrNotFound(read)
  } catch (error) {
    const named = pages.some((page) => Reflect.get(search, page) !== undefined)
    if (!named || !(error instanceof HubFailure) || error.code !== 'REQUEST_MALFORMED') throw error
    const dropped = Object.fromEntries(pages.map((page) => [page, undefined]))
    throw redirect({ to: '.', search: { ...search, ...dropped }, replace: true })
  }
}

/** A path parameter the contract would never issue names no page: the address is not found. */
export function idOrNotFound<S extends z.ZodType>(schema: S, raw: string): z.output<S> {
  const id = schema.safeParse(raw)
  if (!id.success) throw notFound()
  return id.data
}

/** The key of a list read with its text taken out: same company, place and page, whatever is typed. */
function withoutText(key: QueryKey) {
  return JSON.stringify(key, (name, value: unknown) => (name === 'q' ? undefined : value))
}

/**
 * The `placeholderData` of a list read by text: a new text keeps the list on screen until its
 * answer comes, not a skeleton per letter; a new company, place or page never shows the last
 * one's list under the new name.
 */
export function keepWhileTextChanges(queryKey: QueryKey) {
  const here = withoutText(queryKey)
  return <T>(previous: T | undefined, previousQuery: { queryKey: QueryKey } | undefined) =>
    previousQuery !== undefined && withoutText(previousQuery.queryKey) === here
      ? previous
      : undefined
}
