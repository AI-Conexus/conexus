// How an answer of Drive or Sheets reads: Google's refusals, then the body by its schema.
import type { Answered, Failure, ProviderAnswer } from '@conexus/connector-sdk'
import { nativeOf, shapeOf } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleFailureOf, googleLocated } from '../google.ts'

// The causes of a refusal, where Drive puts them (`errors`) and where Sheets does (`details`).
const Causes = z.array(z.looseObject({ reason: z.string().optional() }))
const Caused = z.looseObject({
  error: z.looseObject({ errors: Causes.optional(), details: Causes.optional() }),
})

function causesOf(body: unknown): ReadonlySet<string | undefined> {
  const { errors = [], details = [] } = Caused.safeParse(body).data?.error ?? {}
  return new Set([...errors, ...details].map(({ reason }) => reason))
}

/** The wait when Google limits and names none: it counts the reads of each minute. */
const RATE_WAIT_MS = 60_000

/** A limit a 403 names where `googleFailureOf` does not look: in Sheets' `details`, or the day's. */
const LIMIT_CAUSES = ['RATE_LIMIT_EXCEEDED', 'dailyLimitExceeded']

/**
 * Google's refusals, and ours of a 403 that refuses no file: an API the installation's project never
 * enabled, a scope the login lacks, or a limit. Read as a file's refusal, any would have a copy take
 * every spreadsheet as gone from the source.
 */
function driveFailureOf(answer: ProviderAnswer): Failure | null {
  if (answer.status === 403) {
    const causes = causesOf(answer.body)
    const native = nativeOf(answer, googleLocated)
    if (causes.has('accessNotConfigured') || causes.has('SERVICE_DISABLED'))
      return { kind: 'UNREADABLE', native }
    if (causes.has('ACCESS_TOKEN_SCOPE_INSUFFICIENT')) return { kind: 'AUTH_REFUSED', native }
    if (LIMIT_CAUSES.some((cause) => causes.has(cause)))
      return { kind: 'BUSY', native, waitMs: answer.retryAfterMs ?? RATE_WAIT_MS }
  }
  const failure = googleFailureOf(answer)
  if (failure?.kind !== 'BUSY') return failure
  return { ...failure, waitMs: failure.waitMs ?? RATE_WAIT_MS }
}

/** The answer of a read: its refusal, or its body as `output` reads it. */
export function read<O>(answer: ProviderAnswer, output: z.ZodType<O>): Answered<O> {
  const failure = driveFailureOf(answer)
  if (failure !== null) return failure
  const parsed = output.safeParse(answer.body)
  if (parsed.success) return { kind: 'OK', value: parsed.data }
  const native = nativeOf(answer, googleLocated)
  return { kind: 'UNREADABLE', native: { ...native, reason: shapeOf(parsed.error, answer.body) } }
}
