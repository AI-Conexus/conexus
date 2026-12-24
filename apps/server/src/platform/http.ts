import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { IncomingMessage, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { join } from 'node:path'
import type {
  DeclaredOperation,
  EditOperation,
  FailureCode,
  Operation,
  Person,
  StateOf,
} from '@conexus/hub-api'
import {
  ATTEMPT_KEY_HEADER,
  AttemptKey,
  bodyOfStatus,
  FAILURES,
  PROBLEM_MEDIA_TYPE,
  Problem,
  phraseOf,
} from '@conexus/hub-api'
import fastifyHelmet from '@fastify/helmet'
import fastifyRateLimit from '@fastify/rate-limit'
import fastifyStatic from '@fastify/static'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import Fastify, { LogController } from 'fastify'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import helmet from 'helmet'
import { z } from 'zod'
import type { SessionReader } from './access.ts'
import { CLIENT_ADDRESS_HEADER, headersOf, installAccess } from './access.ts'
import type { AppsDomain, Config } from './config.ts'
import { databaseFailure } from './database.ts'
import type { Compared, Edit, OnlyAt } from './edit.ts'
import { openEdit, openOnlyAt } from './edit.ts'
import type { FailureLog, Named } from './failure.ts'
import { Failure, logFailure } from './failure.ts'
import { logDestination } from './lifecycle.ts'
import { routeOf } from './operation-route.ts'
import { untilClientLeaves, whenReplyEnds } from './reply-lifetime.ts'
import { installPageFiles, sendPage } from './screens.ts'

const REQUEST_TIMEOUT_MS = 30_000
// How long a socket may stay silent, the wait for an answer included: above the 100 s at which
// Cloudflare's edge cuts any answer, so the Hub never cuts one the edge would still carry.
export const CONNECTION_TIMEOUT_MS = 110_000
// Above the 90 s keep-alive of cloudflared's connection to its origin, so the Hub never closes first.
const KEEP_ALIVE_TIMEOUT_MS = 95_000

/** The Hub's headers: it frames only the apps, in the Prévia, and nothing frames it (security S24). */
function helmetOptions(appsDomain: AppsDomain) {
  return {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        manifestSrc: ["'self'"],
        connectSrc: ["'self'"],
        frameSrc: ["'self'", `https://*.${appsDomain}`],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'no-referrer' },
  } as const
}

const ErrorStatus = z.object({ statusCode: z.number().int() })

/** The HTTP status a library error carries, Fastify's or Better Auth's; 500 when it has none. */
export function statusOf(error: unknown): number {
  const status = ErrorStatus.safeParse(error)
  return status.success ? status.data.statusCode : 500
}
// A missing asset answers the JSON 404: streaming the page after the failed file stream would
// stack a second file stream on one reply.
const NOT_A_PAGE = /^\/(api|assets)(\/|\?|$)/

function problemOf(code: FailureCode, traceId: string, person?: string, named?: Named): Problem {
  const row = FAILURES[code]
  return Problem.parse({
    type: `urn:conexus:problem:${code}`,
    title: phraseOf(code, person, named?.operation),
    status: row.status,
    code,
    traceId,
    ...(person === undefined ? {} : { person }),
    ...named,
  })
}

const CLIENT_ERRORS: Partial<Record<number, FailureCode>> = {
  404: 'NOT_FOUND',
  413: 'REQUEST_TOO_LARGE',
  415: 'REQUEST_MEDIA_TYPE_REFUSED',
}

/** Maps by the status or SQLSTATE a library error carries, never by its text (code C50, C52). */
function failureOf(error: unknown): Failure {
  if (error instanceof Failure) return error
  const status = statusOf(error)
  if (status >= 400 && status < 500) {
    return new Failure(CLIENT_ERRORS[status] ?? 'REQUEST_MALFORMED', { cause: error })
  }
  return databaseFailure(error)
}

type SecurityHeaders = ReturnType<typeof helmet>

function answerClientError(
  app: FastifyInstance,
  securityHeaders: SecurityHeaders,
  error: NodeJS.ErrnoException,
  socket: Socket,
) {
  if (error.code === 'ECONNRESET' || !socket.writable) return
  const traceId = randomUUID()
  logFailure(app.log, new Failure('REQUEST_MALFORMED', { details: { traceId }, cause: error }))
  const body = JSON.stringify(problemOf('REQUEST_MALFORMED', traceId))
  const response = new ServerResponse(new IncomingMessage(socket))
  securityHeaders(response.req, response, () => undefined)
  const headers = Object.entries(response.getHeaders()).map(([name, value]) => `${name}: ${value}`)
  socket.end(
    [
      'HTTP/1.1 400 Bad Request',
      `Content-Type: ${PROBLEM_MEDIA_TYPE}`,
      `Content-Length: ${Buffer.byteLength(body)}`,
      'Connection: close',
      ...headers,
      '',
      body,
    ].join('\r\n'),
  )
}

function replyWithFailure(request: FastifyRequest, reply: FastifyReply, failure: Failure) {
  logFailure(request.log, failure)
  return reply
    .code(FAILURES[failure.code].status)
    .type(PROBLEM_MEDIA_TYPE)
    .send(problemOf(failure.code, request.id, failure.person, failure.named))
}

function logServed(request: FastifyRequest, reply: FastifyReply): void {
  request.log.info(
    {
      route: request.routeOptions.url ?? '(unmatched)',
      status: reply.statusCode,
      durationMs: Math.round(reply.elapsedTime),
    },
    'REQUEST_SERVED',
  )
}

/**
 * A read of an address with no route outside /api/ and /assets/ gets the screens' page with 200:
 * only the screens' router knows which addresses are screens, and it says when it found nothing (S48).
 */
export function installErrorHandling(app: FastifyInstance, page: { built: boolean }): void {
  app.setNotFoundHandler((request, reply) => {
    const read = request.method === 'GET' || request.method === 'HEAD'
    if (page.built && read && !NOT_A_PAGE.test(request.url)) return sendPage(reply, 200)
    throw new Failure('NOT_FOUND')
  })
  app.setErrorHandler((error, request, reply) => {
    replyWithFailure(request, reply, failureOf(error))
  })
  app.addHook('onResponse', async (request, reply) => logServed(request, reply))
  // A write to no route is refused before its body is read.
  app.addHook('onRequest', async (request) => {
    if (request.is404 && request.method !== 'GET' && request.method !== 'HEAD') {
      throw new Failure('NOT_FOUND')
    }
  })
}

/**
 * The Fastify instance both listeners share: its limits, its logs and its failure output. Its log
 * goes to the destination `bootLog` uses (`logDestination`): left to pino's default, it would buffer
 * in a `SonicBoom` of its own, and a line of the Hub could reach the pipe after a later line of `bootLog`.
 */
export async function baseServer(config: Config): Promise<FastifyInstance> {
  const options = helmetOptions(config.appsDomain)
  const securityHeaders = helmet(options)
  const app: FastifyInstance = Fastify({
    logger: { level: config.logLevel, stream: logDestination() },
    logController: new LogController({ disableRequestLogging: true, requestIdLogLabel: 'traceId' }),
    genReqId: () => randomUUID(),
    trustProxy: false,
    exposeHeadRoutes: false,
    requestTimeout: REQUEST_TIMEOUT_MS,
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    keepAliveTimeout: KEEP_ALIVE_TIMEOUT_MS,
    frameworkErrors: (error, request, reply) => {
      securityHeaders(request.raw, reply.raw, () => undefined)
      // A malformed URL matches no route, so Fastify runs none of the hooks.
      reply.raw.once('finish', () => logServed(request, reply))
      return replyWithFailure(request, reply, new Failure('REQUEST_MALFORMED', { cause: error }))
    },
    return503OnClosing: false,
    clientErrorHandler: (error, socket) => answerClientError(app, securityHeaders, error, socket),
  })
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  // Fastify answers 415 for a body with no parser; JSON is left the only one (security S25).
  app.removeContentTypeParser('text/plain')
  await app.register(fastifyHelmet, options)
  return app
}

export async function createServer(
  config: Config,
  deps: { webRoot: string; readSession: SessionReader; routes?: (api: FastifyInstance) => void },
): Promise<FastifyInstance> {
  const app = await baseServer(config)
  const built = existsSync(join(deps.webRoot, 'index.html'))
  // The plugin would warn about a missing root in prose; the Hub says it by its code (code C50).
  await app.register(fastifyStatic, { root: deps.webRoot, serve: false, suppressWarning: true })
  if (!built) app.log.warn('WEB_PAGE_MISSING')
  const { publicOrigin } = config
  installErrorHandling(app, { built })
  // A route turns a limit on with `scope.rateLimit(...)`; the count is per client address, and the
  // plugin's memory is the Hub's one process (architecture §7).
  await app.register(fastifyRateLimit, {
    global: false,
    keyGenerator: (request) => String(request.headers[CLIENT_ADDRESS_HEADER] ?? request.ip),
    errorResponseBuilder: () => new Failure('SIGN_IN_ATTEMPTS_EXCEEDED'),
  })
  await app.register(async (api) => {
    installAccess(api, { publicOrigin, readSession: deps.readSession })
    deps.routes?.(api)
  })
  installPageFiles(app)
  return app
}

/**
 * What every handler gives back: the body the operation's schema checks, the cookies to set and
 * work to run once the reply is sent, so the answer never waits for it.
 */
export type Answer<T> = Readonly<{
  body: T
  setCookie: readonly string[]
  afterReply?: (() => Promise<void>) | undefined
  /** The success status when it is not the operation's declared one. */
  status?: 200 | 201 | 202 | undefined
}>

/** A success that answers with a status the operation declares in `alsoAnswers` (`runLakeCopy`: 200 when a round was already open); any other status is a program error. */
export function answerAs<T>(operation: Operation, status: 200 | 201 | 202, body: T): Answer<T> {
  if (bodyOfStatus(operation, status) === undefined) {
    throw new Error(`${operation.id} does not declare a ${status} answer`)
  }
  return { body, setCookie: [], status }
}

export function answer<T>(
  body: T,
  setCookie: readonly string[] = [],
  afterReply?: () => Promise<void>,
): Answer<T> {
  return { body, setCookie, afterReply }
}

export type Body<O extends Operation> = O['success'] extends {
  status: 200 | 201 | 202
  body: infer S extends z.ZodType
}
  ? z.input<S>
  : undefined
type Parsed<O extends Operation, K extends 'params' | 'query' | 'body'> = NonNullable<
  O['input']
>[K] extends infer S extends z.ZodType
  ? { [P in K]: z.output<S> }
  : unknown
type ActsOnlyAt = { write: { kind: 'command'; onlyAt: string } }
/** An edit's `from` and `set` reach the handler as `edit`, which alone writes from them. */
type BodyOf<O extends Operation> = O extends EditOperation
  ? NonNullable<O['input']>['body'] extends infer S extends z.ZodType
    ? { body: Omit<z.output<S>, 'from' | 'set'> }
    : unknown
  : Parsed<O, 'body'>
type PieceOf<O extends Operation> = O extends EditOperation
  ? { edit: Edit<StateOf<O>> }
  : O extends ActsOnlyAt
    ? { seen: OnlyAt<unknown> }
    : unknown
export type Input<O extends Operation> = {
  headers: Headers
  log: FailureLog
  /** The request's id, the one every log line of it carries as `traceId`. */
  traceId: string
  signal: AbortSignal
} & Parsed<O, 'params'> &
  Parsed<O, 'query'> &
  BodyOf<O> &
  PieceOf<O> &
  (O['attemptKey'] extends true ? { attemptKey: string } : unknown) &
  (O['session'] extends 'none'
    ? unknown
    : O['edge'] extends true
      ? unknown
      : O['session'] extends 'optional'
        ? { person: Person | undefined }
        : { person: Person; sessionToken: string })
/** What a handler gives back: an edit or a command over a seen version answers only through the common piece. */
export type Handled<O extends Operation> = O extends EditOperation | ActsOnlyAt
  ? Promise<Compared<Answer<Body<O>>>>
  : Answer<Body<O>> | Promise<Answer<Body<O>>>
type Handler<O extends Operation> = (input: Input<O>) => Handled<O>

/** `never` for an operation that declares its access, which only the identity's gate serves. */
type Ungated<O> = O extends { access: string } ? never : unknown

/** The parts are parsed with the operation's schemas, and the reply checked before it is sent. */
export function serve<O extends DeclaredOperation>(
  app: FastifyInstance,
  operation: O & Ungated<O>,
  handler: Handler<O>,
): void
export function serve(app: FastifyInstance, operation: Operation, handler: RawHandler): void {
  register(app, operation, handler)
}

/** A request's parts before a signature gives them the operation's types. */
export type RawInput = {
  headers: Headers
  log: FailureLog
  traceId: string
  signal: AbortSignal
  params: unknown
  query: unknown
  body: unknown
  attemptKey: string | undefined
  person: Person | undefined
  sessionToken: string | undefined
  edit: Edit<Record<string, unknown>> | undefined
  seen: OnlyAt<unknown> | undefined
}
type RawAnswer = Answer<unknown> | Compared<Answer<unknown>>
export type RawHandler = (input: RawInput) => RawAnswer | Promise<RawAnswer>

/** Which piece the contract sends a write through, and the body its handler sees. */
function pieceOf({ write }: Operation, body: unknown) {
  if (write?.kind === 'edit' && write.state !== undefined) {
    const { from, set, ...address } = body as Record<'from' | 'set', Record<string, unknown>>
    return { body: address, edit: openEdit(write.state, { from, set }), seen: undefined }
  }
  const at = write?.kind === 'command' ? write.onlyAt : undefined
  const seen = at === undefined ? undefined : openOnlyAt(Object(body)[at])
  return { body, edit: undefined, seen }
}

/**
 * The route itself. `serve` calls it for an operation with no declared access, and identity's gate
 * for one that declares it, around its admission.
 */
export function register(app: FastifyInstance, operation: Operation, handler: RawHandler): void {
  app.route({
    ...routeOf(operation),
    handler: async (request, reply) => {
      const piece = pieceOf(operation, request.body)
      const input = {
        headers: headersOf(request),
        log: request.log,
        traceId: request.id,
        signal: untilClientLeaves(reply),
        params: request.params,
        query: request.query,
        ...piece,
        attemptKey: operation.attemptKey
          ? AttemptKey.parse(request.headers[ATTEMPT_KEY_HEADER.toLowerCase()])
          : undefined,
        ...(request.signedIn ?? { person: undefined, sessionToken: undefined }),
      }
      const handled = await handler(input)
      const compares = piece.edit !== undefined || piece.seen !== undefined
      const { body, setCookie, afterReply, status } = compares
        ? (handled as Compared<Answer<unknown>>).answer
        : (handled as Answer<unknown>)
      if (setCookie.length > 0) reply.header('set-cookie', setCookie)
      whenReplyEnds(reply, () => {
        afterReply?.().catch((error: unknown) => logFailure(request.log, failureOf(error)))
      })
      const { success } = operation
      const code = status ?? success.status
      if (code !== success.status && bodyOfStatus(operation, code) === undefined)
        throw new Error(`${operation.id} does not declare a ${code} answer`)
      return reply.code(code).send(body)
    },
  })
}
