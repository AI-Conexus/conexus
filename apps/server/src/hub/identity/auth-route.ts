import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { Config } from '../../infra/config/config.ts'
import { headersOf } from '../../infra/http/access.ts'
import type { Auth } from './auth.ts'
import { withRequestLog } from './auth.ts'
import { inLibrary } from './auth-refusals.ts'

const BASE_PATH = '/api/auth/*'

/** What the Hub's own gates answer before the library does; the library's refusals are its own. */
const GATES = [
  'DATABASE_UNAVAILABLE',
  'REQUEST_ORIGIN_REFUSED',
  'REQUEST_MEDIA_TYPE_REFUSED',
  'REQUEST_MALFORMED',
] as const

/**
 * Hands every request under /api/auth to the library's own handler, as its Fastify guide shows
 * (integrations/fastify.mdx): the library answers its endpoints, and `disabledPaths` in `auth.ts`
 * closes the ones no screen uses. Neither reads a session before the handler, which asks for the cookie
 * itself, and a write is limited by the client's address.
 */
export function registerAuthRoute(
  app: FastifyInstance,
  deps: { auth: Auth; config: Config },
): void {
  async function handle(request: FastifyRequest, reply: FastifyReply) {
    const hasBody = request.method !== 'GET' && request.method !== 'HEAD'
    const answer = await withRequestLog(request.log, () =>
      inLibrary(() =>
        deps.auth.handler(
          new Request(`${deps.config.publicOrigin}${request.url}`, {
            method: request.method,
            headers: headersOf(request),
            body: hasBody ? JSON.stringify(request.body) : undefined,
          }),
        ),
      ),
    )
    reply.status(answer.status)
    for (const [name, value] of answer.headers) {
      if (name !== 'set-cookie') reply.header(name, value)
    }
    reply.header('set-cookie', answer.headers.getSetCookie())
    return answer.body === null ? null : await answer.text()
  }
  app.get(BASE_PATH, { config: { session: 'none', failures: GATES } }, handle)
  app.post(BASE_PATH, { config: { session: 'none', clientAddress: true, failures: GATES } }, handle)
}
