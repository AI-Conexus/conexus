import type { FailureCode, Person } from '@conexus/contracts'
import { fromNodeHeaders } from 'better-auth/node'
import type { FastifyInstance, FastifyRequest, RouteOptions } from 'fastify'
import type { PublicOrigin } from '../config/config.ts'
import { Failure } from '../failure.ts'

declare module 'fastify' {
  /** What a route of the Hub's API scope says about itself (security S48). */
  // biome-ignore lint/style/useConsistentTypeDefinitions: a module augmentation merges only an interface
  interface FastifyContextConfig {
    /** Absent means `required`: a route that forgets to say is closed, never open. */
    session?: 'required' | 'optional' | 'none'
    /** The write is limited by the Tunnel's client address (security S29). */
    clientAddress?: true | undefined
    /** The one route a navigation from another site reaches: the app handoff (S48). */
    navigation?: true
    /** The route lives only on the edge listener (S48). */
    edge?: true | undefined
    failures?: readonly FailureCode[]
  }
  // biome-ignore lint/style/useConsistentTypeDefinitions: a module augmentation merges only an interface
  interface FastifyRequest {
    signedIn: SignedIn | null
  }
}

/** The Tunnel puts the client's address here; the attempt limits key on it (security S28, S29). */
export const CLIENT_ADDRESS_HEADER = 'cf-connecting-ip'

/** Reads the session a request carries; the identity subject owns it and main.ts hands it over. */
export type SessionReader = (request: {
  headers: Headers
}) => Promise<
  | { kind: 'SIGNED_IN'; person: Person; sessionToken: string; setCookie: readonly string[] }
  | { kind: 'SIGNED_OUT' }
>

/** The session the hook read: its person, and its token for the routes that end or hand it on. */
type SignedIn = { person: Person; sessionToken: string }

export function headersOf(request: FastifyRequest): Headers {
  return fromNodeHeaders(request.headers)
}

/** Another site's page may not make the browser call the API, reads included (security S24). */
function checkSite(request: FastifyRequest): void {
  const site = request.headers['sec-fetch-site']
  if (site !== undefined && site !== 'same-origin' && site !== 'none') {
    throw new Failure('REQUEST_ORIGIN_REFUSED')
  }
}

/**
 * The handoff takes a navigation from any site, the app's host included, and nothing else: a fetch
 * or a frame of another site's page is refused (security S22, S48).
 */
function checkNavigation(request: FastifyRequest): void {
  const mode = request.headers['sec-fetch-mode']
  const dest = request.headers['sec-fetch-dest']
  if ((mode !== undefined && mode !== 'navigate') || (dest !== undefined && dest !== 'document')) {
    throw new Failure('REQUEST_ORIGIN_REFUSED')
  }
}

/** A form post from another site is the one write a browser sends with cookies and no preflight. */
function checkWrite(request: FastifyRequest, publicOrigin: PublicOrigin): void {
  const site = request.headers['sec-fetch-site']
  if (request.headers.origin !== publicOrigin || (site !== undefined && site !== 'same-origin')) {
    throw new Failure('REQUEST_ORIGIN_REFUSED')
  }
}

function refuse(route: RouteOptions, reason: string): never {
  const where = `${[route.method].flat().join('|')} ${route.url}`
  throw new Failure('INTERNAL_UNEXPECTED', { details: { route: where, reason } })
}

/** The edge listener serves only `edge` routes: no session, cookie or Origin is read there (S48). */
export function installEdgeAccess(app: FastifyInstance): void {
  app.addHook('onRoute', (route) => {
    if (!route.config?.edge) refuse(route, 'only an edge route lives on the edge listener')
  })
}

/**
 * The Hub's API scope: every route registered in it gets the browser boundary and its session read.
 * The pages, the edge listener and Mastra's routes live in sibling scopes and get none of it.
 */
export function installAccess(
  app: FastifyInstance,
  deps: { publicOrigin: PublicOrigin; readSession: SessionReader },
): void {
  app.decorateRequest('signedIn', null)
  app.addHook('onRoute', (route) => {
    if (route.config?.edge) refuse(route, 'an edge route does not live on the public listener')
  })
  app.addHook('onRequest', async (request, reply) => {
    const { session = 'required', clientAddress, navigation } = request.routeOptions.config
    if (navigation) checkNavigation(request)
    else checkSite(request)
    if (request.method !== 'GET') checkWrite(request, deps.publicOrigin)
    if (clientAddress && !request.headers[CLIENT_ADDRESS_HEADER])
      throw new Failure('REQUEST_MALFORMED')
    if (session === 'none') return
    const read = await deps.readSession({ headers: headersOf(request) })
    if (read.kind === 'SIGNED_OUT') {
      if (session === 'required') throw new Failure('SESSION_REQUIRED')
      return
    }
    request.signedIn = { person: read.person, sessionToken: read.sessionToken }
    if (read.setCookie.length > 0) reply.header('set-cookie', read.setCookie)
  })
}
