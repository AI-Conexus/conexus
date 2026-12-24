import { z } from 'zod'
import type { FailureCode } from './failures.ts'

/** The header of an attempt-keyed write, and its UUID format (code C37). */
export const ATTEMPT_KEY_HEADER = 'Idempotency-Key'
export const AttemptKey = z.uuid()

/**
 * What a write says it does about another person's change (code C38, card #2350). `command`:
 * repeating it changes nothing more. `edit`: the body carries what its author saw, and its handler
 * refuses a write over something else with `WRITE_STALE`. `last-writer-wins`: chosen, with the reason.
 * A declaration only: nothing reads it yet, and the handler does the comparison.
 */
type WriteKind =
  | { kind: 'command' }
  | { kind: 'edit' }
  | { kind: 'last-writer-wins'; reason: string }

export type Operation = {
  id: string
  summary: string
  /**
   * The action a member's role takes to call it, by its name in the server's table of actions. The
   * server's gate admits by it, and only the gate serves an operation that declares it.
   */
  access?: string
  /** Absent, the session is read first and required; `optional` reads it, `none` does not (S48). */
  session?: 'optional' | 'none'
  /** A write with no session, limited by the Tunnel's client address (security S29). */
  clientAddress?: true
  /** Served only on the listener the apps' dispatcher alone reaches, with no session (S48). */
  edge?: true
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /** A path parameter is written `{name}` and read by `input.params`. */
  path: `/api/${string}`
  bodyLimit: number
  input?: { params?: z.ZodType; query?: z.ZodType; body?: z.ZodType }
  /** A body the schema refuses names its place in the Problem's `path`, for a form to show it there. Only where every key of the body is the contract's own, since the path echoes the keys. */
  namesRefusedPath?: true
  /** The write takes the `ATTEMPT_KEY_HEADER` header, an `AttemptKey` (code C37). */
  attemptKey?: true
  /** Optional until every write declares it (card #2350). */
  write?: WriteKind
  success:
    | { status: 200; body: z.ZodType }
    | { status: 201; body: z.ZodType }
    | { status: 202; body: z.ZodType }
    | { status: 202 | 204 }
  /** Other success statuses the handler may answer, each with its own body (`runLakeCopy`: 200 `already`). */
  alsoAnswers?: readonly { status: 200 | 201 | 202; body: z.ZodType }[]
  failures: readonly FailureCode[]
}

const DECLARED: unique symbol = Symbol('conexus.operation')

/** Declared through `defineOperation`: the only kind `serve` takes and the emitter emits. */
export type DeclaredOperation = Operation & { readonly [DECLARED]: true }

export function defineOperation<const O extends Operation>(operation: O): O & DeclaredOperation {
  return { ...operation, [DECLARED]: true }
}

export function isDeclaredOperation(value: unknown): value is DeclaredOperation {
  return typeof value === 'object' && value !== null && DECLARED in value
}

/**
 * The failures the platform answers around every operation's handler (code C28, C26): `serve`
 * registers them with the operation's own, the OpenAPI document lists them, and the test door
 * allows them. Fastify reads a body whatever the method, so even an operation with no `input.body`
 * is refused for a body's media type and size.
 */
const PLATFORM_FAILURES = [
  'REQUEST_ORIGIN_REFUSED',
  'REQUEST_MALFORMED',
  'REQUEST_MEDIA_TYPE_REFUSED',
  'REQUEST_TOO_LARGE',
  'INTERNAL_UNEXPECTED',
] as const satisfies readonly FailureCode[]

/** What an operation can answer besides its success: the platform's failures and its own. */
export function failuresOf(operation: Operation): FailureCode[] {
  return [...new Set<FailureCode>([...PLATFORM_FAILURES, ...operation.failures])]
}

/** The body schema of a success status the operation declares; `undefined` when it declares none. */
export function bodyOfStatus(operation: Operation, status: number): z.ZodType | undefined {
  const { success } = operation
  if (success.status === status) return 'body' in success ? success.body : undefined
  return operation.alsoAnswers?.find((also) => also.status === status)?.body
}
