import type {
  FailureCode,
  MigrationCause,
  ProblemAgents,
  ProblemField,
  ProblemPosition,
  ProblemReason,
} from '@conexus/contracts'
import { FAILURES } from '@conexus/contracts'

export type Scalar = string | number | boolean

export type FailureLog = {
  info(fields: Record<string, Scalar>, message: string): void
  error(fields: Record<string, Scalar>, message: string): void
}

const CAUSE_DEPTH = 5
const FRAME_COUNT = 3

/** The field, the reason and the agents a refusal names to the person (step 24.3). */
export type Named = Readonly<{
  field?: ProblemField
  /** The label of the operation the phrase names, where the row has `{operation}`. */
  operation?: string
  reason?: ProblemReason
  agents?: ProblemAgents
  table?: string
  position?: ProblemPosition
  /** The place, from 0, of the test of the request that the refusal names. */
  test?: number
  /** The part of the body the refusal is for, as a JSON Pointer; never what was typed. */
  path?: string
}>

export class Failure extends Error {
  readonly code: FailureCode
  readonly details: Readonly<Record<string, Scalar>>
  /** A name the phrase says to the person; never logged. */
  readonly person: string | undefined
  /** Why a migration did not enter, for the Prévia's line; names only, never a value, never logged. */
  readonly migration: MigrationCause | undefined
  /** What a refusal names for the screen (the Problem's extension members), written by its owner. */
  readonly named: Named

  constructor(
    code: FailureCode,
    options: {
      details?: Record<string, Scalar>
      person?: string
      migration?: MigrationCause
      named?: Named
      cause?: unknown
    } = {},
  ) {
    const details = options.details ?? {}
    const named = Object.entries(details).map(([key, value]) => `${key}=${value}`)
    super([code, ...named].join(' '), { cause: options.cause })
    this.name = 'Failure'
    this.code = code
    this.details = details
    this.person = options.person
    this.migration = options.migration
    this.named = options.named ?? {}
  }
}

/** `error` and the causes it carries, outermost first, at most `CAUSE_DEPTH` of them. */
export function causeChain(error: unknown): unknown[] {
  const chain: unknown[] = []
  for (let cause = error; cause !== undefined && chain.length < CAUSE_DEPTH; ) {
    chain.push(cause)
    cause = cause instanceof Error ? cause.cause : undefined
  }
  return chain
}

function frames(error: unknown): string {
  if (!(error instanceof Error) || error.stack === undefined) return ''
  return error.stack
    .split('\n')
    .filter((line) => line.trimStart().startsWith('at '))
    .slice(0, FRAME_COUNT)
    .map((line) => line.trim())
    .join(' | ')
}

function systemCode(chain: unknown[]): string | undefined {
  for (const cause of chain) {
    if (typeof cause === 'object' && cause !== null && 'code' in cause) {
      if (typeof cause.code === 'string') return cause.code
    }
  }
  return undefined
}

/**
 * Logs only scalar fields: the types and frames of the cause, never its text (S41). `about` names
 * what the failure happened to, such as the account a queue skipped.
 */
export function logFailure(
  log: FailureLog,
  failure: Failure,
  about: Record<string, Scalar> = {},
  line: string = failure.code,
): void {
  const row = FAILURES[failure.code]
  const chain = causeChain(failure.cause)
  const fields: Record<string, Scalar> = {
    ...about,
    category: row.category,
    status: row.status,
    ...failure.details,
  }
  if (chain.length > 0) {
    fields.causes = chain
      .map((cause) => (cause instanceof Error ? cause.name : typeof cause))
      .join(' <- ')
    fields.frames = frames(chain.at(-1))
    const code = systemCode(chain)
    if (code !== undefined) fields.code = code
  }
  if (row.category === 'USER') log.info(fields, line)
  else log.error(fields, line)
}
