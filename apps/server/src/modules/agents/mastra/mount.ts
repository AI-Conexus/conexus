import type { FailureCode } from '@conexus/contracts'
import { PLATFORM_FAILURES, Problem } from '@conexus/contracts'
import type { Mastra } from '@mastra/core/mastra'
import { RequestContext } from '@mastra/core/request-context'
import { MastraServer } from '@mastra/fastify'
import type { ServerRoute } from '@mastra/server/server-adapter'
import { SERVER_ROUTES } from '@mastra/server/server-adapter'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { Failure } from '../../../infra/failure.ts'

/** A Mastra route by method and path, as `SERVER_ROUTES` declares it. */
export type MastraRouteKey = `${'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'} /${string}`

const MOUNT_FAILURES: readonly FailureCode[] = [
  ...PLATFORM_FAILURES,
  'NOT_FOUND',
  'SESSION_REQUIRED',
  'DATABASE_UNAVAILABLE',
]

function declared(key: MastraRouteKey): ServerRoute {
  const route = SERVER_ROUTES.find(({ method, path }) => `${method} ${path}` === key)
  if (route === undefined) throw new Error(`Mastra declares no route ${key}`)
  return route
}

/**
 * Opens a fixed list of Mastra's routes inside the server's API scope (decision 0102), never
 * `init()`, which opens all of them. The session, Origin and media type refusals are the scope's.
 */
export function mountMastra(
  api: FastifyInstance,
  mount: {
    mastra: Mastra
    prefix: `/api/${string}`
    open: readonly MastraRouteKey[]
    /** Admits the request or throws; what it returns is the only context the run sees. */
    guard: (request: FastifyRequest) => Promise<Readonly<Record<string, unknown>>>
  },
): void {
  const routes = mount.open.map(declared)
  void api.register(async (scope) => {
    // What `failuresOf` gives an operation, for routes that no operation declares.
    scope.addHook('onRoute', (route) => {
      route.config = { ...route.config, failures: MOUNT_FAILURES }
    })
    const admitted = new WeakMap<FastifyRequest, Readonly<Record<string, unknown>>>()
    scope.addHook('onRequest', async (request) => {
      admitted.set(request, await mount.guard(request))
    })
    // Mastra answers a failure as `{error}`: past 500 the browser gets the server's Problem.
    scope.addHook('preSerialization', async (_request, reply, payload) => {
      if (reply.statusCode < 500 || Problem.safeParse(payload).success) return payload
      throw new Failure('INTERNAL_UNEXPECTED', { cause: payload })
    })
    const server = new MastraServer({ app: scope, mastra: mount.mastra })
    server.registerContextMiddleware()
    // Mastra's middleware adds a multipart parser; a write takes JSON only (security S24, S25).
    scope.removeContentTypeParser('multipart/form-data')
    // After Mastra's own hook, which takes a context the client sends in the body or the query.
    scope.addHook('preHandler', async (request) => {
      request.requestContext = new RequestContext(Object.entries(admitted.get(request) ?? {}))
    })
    for (const route of routes) await server.registerRoute(scope, route, { prefix: mount.prefix })
  })
}
