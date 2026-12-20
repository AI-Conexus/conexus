// How Conta Azul answers, read once for every operation (developers.contaazul.com/commonmistakes).
import type { Answered, Failure, Native, ProviderAnswer, Rows } from '@conexus/connector-sdk'
import { failedBy, isOk, nativeOf, shapeOf } from '@conexus/connector-sdk'
import { z } from 'zod'

/**
 * Its three error bodies: `{ error }` of a route (400, 404, 422, 5xx), `{ error, error_description }`
 * of the access check (401, 429) and of OAuth. `error` is the stable code of the last two and the
 * message of the first; `error_description` is the message.
 */
const Refusal = z.looseObject({
  error: z.string().optional(),
  error_description: z.string().optional(),
})

export function located(body: unknown): Pick<Native, 'code' | 'message'> {
  const found = Refusal.safeParse(body)
  if (!found.success) return { code: null, message: null }
  const { error, error_description } = found.data
  if (error_description !== undefined) return { code: error ?? null, message: error_description }
  return { code: null, message: error ?? null }
}

/** A 401 is `invalid_token`, a key invalid or ended: the Hub renews once and repeats. A 429 waits its `Retry-After`. */
export function failureOf(answer: ProviderAnswer): Failure | null {
  if (isOk(answer.status)) return null
  const native = nativeOf(answer, located)
  return answer.status === 401 ? { kind: 'TOKEN_EXPIRED', native } : failedBy(answer, native)
}

/** The answer of a read whose `output` turns the body into rows. */
export function rowsAnswer(output: z.ZodType<Rows>) {
  return (answer: ProviderAnswer): Answered<Rows> => {
    const failure = failureOf(answer)
    if (failure) return failure
    const parsed = output.safeParse(answer.body)
    if (!parsed.success)
      return {
        kind: 'UNREADABLE',
        native: { ...nativeOf(answer, located), reason: shapeOf(parsed.error, answer.body) },
      }
    return parsed.data.linhas.length === 0
      ? { kind: 'OK', value: parsed.data, empty: true }
      : { kind: 'OK', value: parsed.data }
  }
}
