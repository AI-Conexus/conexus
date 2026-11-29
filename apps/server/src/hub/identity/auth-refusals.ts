import type { FailureCode } from '@conexus/hub-api'
import { z } from 'zod'
import { databaseFailure } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { statusOf } from '../../platform/http.ts'

/** The Hub's code for each library refusal a call expects, by the library's code or by status. */
type Refusals = Partial<Record<string, FailureCode>>
const RefusalBody = z.object({ code: z.string() })
const Thrown = z.object({ body: z.unknown() })

/** One reader of a refusal, thrown by `auth.api` or answered by `auth.handler` (code C52). */
function refusalOf(refusals: Refusals, status: number, body: unknown) {
  const named = RefusalBody.safeParse(body)
  const reason = named.success ? named.data.code : String(status)
  const code = (named.success ? refusals[named.data.code] : undefined) ?? refusals[status]
  return code === undefined ? undefined : { code, reason }
}

/**
 * Runs a library call inside a command: a refusal the call names becomes the Hub's failure, and
 * any other error goes on to the command, which maps it.
 */
export async function refusedAs<T>(work: () => Promise<T>, refusals: Refusals): Promise<T> {
  try {
    return await work()
  } catch (error) {
    const thrown = Thrown.safeParse(error)
    const refusal = refusalOf(refusals, statusOf(error), thrown.success ? thrown.data.body : null)
    if (refusal === undefined) throw error
    throw new Failure(refusal.code, { details: { reason: refusal.reason }, cause: error })
  }
}

/**
 * The failure of a reply `auth.handler` refused: a refusal the call names, else a malformed request,
 * or the database for a 5xx, its one outside system.
 */
export async function refusedReply(reply: Response, refusals: Refusals): Promise<Failure> {
  // biome-ignore lint/plugin: an unreadable body is a refusal with no code, and refusalOf parses what it reads (C27, C53)
  const body: unknown = await reply.json().catch(() => null)
  const refusal = refusalOf(refusals, reply.status, body)
  if (refusal !== undefined)
    return new Failure(refusal.code, { details: { reason: refusal.reason } })
  return new Failure(reply.status < 500 ? 'REQUEST_MALFORMED' : 'DATABASE_UNAVAILABLE')
}

/**
 * Runs a call into the library. Its one outside system is the database, so a failure it cannot
 * name, such as a 500 whose cause holds no SQLSTATE, is the database's (code C50, C52).
 */
export async function inLibrary<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    const failure = databaseFailure(error)
    if (failure.code !== 'INTERNAL_UNEXPECTED' || statusOf(error) < 500) throw failure
    throw new Failure('DATABASE_UNAVAILABLE', { cause: error })
  }
}
