// What every route of the invented system answers: an ended token, its refusal, or a body a schema reads.
import type { Answered, ProviderAnswer } from '@conexus/connector-sdk'
import { failedBy, nativeOf } from '@conexus/connector-sdk'
import { z } from 'zod'

export const TOKEN_ENDED = 'TOKEN_ENDED'

const Refusal = z.looseObject({ code: z.string(), message: z.string(), details: z.string() })

function located(body: unknown) {
  const refusal = Refusal.safeParse(body)
  return refusal.success
    ? { code: refusal.data.code, message: `${refusal.data.message} ${refusal.data.details}` }
    : { code: null, message: null }
}

/** One reader for every route: an ended token, the provider's refusal, or a body the schema reads. */
export function reading<O>(body: z.ZodType<O>) {
  return (answer: ProviderAnswer): Answered<O> => {
    const native = nativeOf(answer, located)
    if (answer.status === 403 && native.code === TOKEN_ENDED)
      return { kind: 'TOKEN_EXPIRED', native }
    if (answer.status !== 200) return failedBy(answer, native)
    const read = body.safeParse(answer.body)
    return read.success ? { kind: 'OK', value: read.data } : { kind: 'UNREADABLE', native }
  }
}
