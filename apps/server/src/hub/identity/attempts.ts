import type { FailureCode } from '@conexus/hub-api'
import { CLIENT_ADDRESS_HEADER } from '../../platform/access.ts'
import type { Config } from '../../platform/config.ts'
import type { FailureLog } from '../../platform/failure.ts'
import type { Auth } from './auth.ts'
import { withRequestLog } from './auth.ts'
import { inLibrary, refusedReply } from './auth-refusals.ts'

const FORWARDED = ['origin', CLIENT_ADDRESS_HEADER, 'user-agent', 'cookie']

/** Counts one attempt on `path` against the caller's address; the limit answers `exceeded`. */
export async function countAttempt(
  deps: { auth: Auth; config: Config },
  input: { headers: Headers; log: FailureLog; path: string; exceeded: FailureCode },
): Promise<void> {
  const sent = new Headers({ 'content-type': 'application/json' })
  for (const name of FORWARDED) {
    const value = input.headers.get(name)
    if (value !== null) sent.set(name, value)
  }
  const request = new Request(`${deps.config.publicOrigin}/api/auth${input.path}`, {
    method: 'POST',
    headers: sent,
    body: '{}',
  })
  const reply = await withRequestLog(input.log, () => inLibrary(() => deps.auth.handler(request)))
  if (!reply.ok) throw await refusedReply(reply, { 429: input.exceeded })
}
