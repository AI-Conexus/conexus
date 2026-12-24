// How an answer of Drive or Sheets reads: Google's refusals, then the body by its schema.
import type { Answered, Failure, ProviderAnswer } from '@conexus/connector-sdk'
import { nativeOf, shapeOf } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleFailureOf, googleLocated } from '../google.ts'

// An API the installation's project never enabled answers 403 for every file: Drive by this
// reason, Sheets by a detail.
const Disabled = z.union([
  z.looseObject({
    error: z.looseObject({
      errors: z.array(z.looseObject({ reason: z.literal('accessNotConfigured') })).min(1),
    }),
  }),
  z.looseObject({
    error: z.looseObject({
      details: z.array(z.looseObject({ reason: z.string().optional() })),
    }),
  }),
])

function isDisabled(body: unknown): boolean {
  const found = Disabled.safeParse(body)
  if (!found.success) return false
  const { error } = found.data
  return (
    'errors' in error ||
    ('details' in error && error.details.some(({ reason }) => reason === 'SERVICE_DISABLED'))
  )
}

/**
 * Google's refusals, and one of ours: an API that is off is no refusal of a file, or a copy would
 * take every spreadsheet as gone from the source.
 */
export function driveFailureOf(answer: ProviderAnswer): Failure | null {
  if (answer.status === 403 && isDisabled(answer.body))
    return { kind: 'UNREADABLE', native: nativeOf(answer, googleLocated) }
  return googleFailureOf(answer)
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
