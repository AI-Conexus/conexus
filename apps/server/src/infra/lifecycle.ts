import closeWithGrace from 'close-with-grace'
import type { FastifyInstance } from 'fastify'
import Fastify from 'fastify'
import pino from 'pino'
import type { Config } from './config/config.ts'
import { Failure, logFailure } from './failure.ts'
import { traceFields } from './tracing/trace.ts'

/** How long the Hub's close takes at most once nothing is waited for (code C62). */
export const SHUTDOWN_DEADLINE_MS = 15_000
/**
 * How long the Hub waits for answers in flight at a stop signal before it cuts them (founder E1;
 * Cloudflare Durable Objects defer a code update up to 300 s).
 */
export const TURN_SETTLE_MS = 180_000
/** The Mastra deployer's default `drainTimeout` (`deployer/src/server/index.ts:590`, 1.78). */
const DRAIN_MS = 5_000

const destinations = new Map<number, ReturnType<typeof pino.destination>>()

/**
 * The one synchronous destination of the Hub's logs, per file descriptor: `bootLog` and the Hub's
 * own logger share it, so their lines reach the pipe in the order they were emitted, and none is
 * left in a queue when `close-with-grace` calls `process.exit`. `process.stdout` is not that:
 * on a full pipe Node queues the rest asynchronously and the exit drops it. The first-person
 * command logs to stderr: its stdout is the terminal of infra/first-person.sh, where the link goes.
 */
export function logDestination(command = process.argv[2]) {
  const fd = command === 'first-person' ? 2 : 1
  const found = destinations.get(fd) ?? pino.destination({ dest: fd, sync: true })
  destinations.set(fd, found)
  return found
}

/** Every logger of the Hub: one destination, and the trace id on each line written inside a trace. */
export function loggerOptions(level: Config['logLevel'], command = process.argv[2]) {
  return { level, stream: logDestination(command), mixin: traceFields }
}

export function bootLog(level: Config['logLevel'], command = process.argv[2]) {
  return Fastify({ logger: loggerOptions(level, command) }).log
}

/** Fastify's own listening line is prose; the Hub logs its code once both listeners are up (C50). */
export async function listenQuietly(app: FastifyInstance, port: number): Promise<void> {
  const { level } = app.log
  app.log.level = 'silent'
  try {
    await app.listen({ host: '0.0.0.0', port })
  } finally {
    app.log.level = level
  }
}

/** What the Hub does when it ends, in this order (`shutDown`). */
type ShutdownSteps = {
  /** Refuses new work and waits for the live work until `bound` aborts, the listeners open. */
  settle: (bound: AbortSignal) => Promise<void>
  drain: () => Promise<void>
  release: () => Promise<void>
}

/** The whole shutdown's deadline at a stop signal: the wait, then the close. */
function graceOf(settleMs: number, closeMs: number) {
  return settleMs + closeMs
}
export const SHUTDOWN_GRACE_MS = graceOf(TURN_SETTLE_MS, SHUTDOWN_DEADLINE_MS)

/**
 * The shutdown's order (code C62): at a stop signal (`settleMs`), `settle` first with the listeners
 * still open, so answers in flight write and new ones are refused (founder E1); then the listeners
 * close while `drain` stops what is left; then `release` the stores. An unexpected error does not
 * wait: the process is in an unknown state, and no update is coming.
 */
export async function shutDown(
  listeners: FastifyInstance[],
  steps: ShutdownSteps,
  settleMs?: number,
): Promise<void> {
  if (settleMs !== undefined) await steps.settle(AbortSignal.timeout(settleMs))
  await closeListeners(listeners, steps.drain)
  await steps.release()
}

/**
 * One shutdown path (`shutDown`); a second signal exits at once. close-with-grace's own lines are
 * prose, so its logger is off and each of its cases logs a code here (C50).
 */
export function shutDownOnSignal(
  app: FastifyInstance,
  edge: FastifyInstance,
  steps: ShutdownSteps,
  // A test's shorter waits: the whole deadline is still the wait's share plus the close's.
  { turnSettleMs = TURN_SETTLE_MS, shutdownDeadlineMs = SHUTDOWN_DEADLINE_MS } = {},
) {
  function unexpected(cause: unknown) {
    logFailure(app.log, new Failure('INTERNAL_UNEXPECTED', { cause }))
  }
  return closeWithGrace(
    {
      delay: graceOf(turnSettleMs, shutdownDeadlineMs),
      logger: false,
      onSecondSignal: (signal) => app.log.error({ signal }, 'SHUTDOWN_FORCED'),
      onSecondError: unexpected,
      onTimeout: (delay) => app.log.error({ deadlineMs: delay }, 'SHUTDOWN_TIMED_OUT'),
    },
    async ({ signal, err }) => {
      if (err) unexpected(err)
      app.log.info(signal === undefined ? {} : { signal }, 'SHUTTING_DOWN')
      try {
        await shutDown([app, edge], steps, signal === undefined ? undefined : turnSettleMs)
      } catch (error) {
        unexpected(error)
        throw error
      }
    },
  )
}

/**
 * The listeners close in the Mastra deployer's order (`deployer/src/server/index.ts:713-734`, 1.78):
 * they stop accepting, idle connections are closed at once and every 100 ms, and what is still
 * open `DRAIN_MS` after the close began is cut, with a warning. One difference: `drain` runs
 * inside that window and also stops Mastra, which the deployer does after it. A request that ends
 * inside the window keeps its database; one still running after the cut finds the pools closed by
 * `release`, as in the deployer.
 */
export async function closeListeners(listeners: FastifyInstance[], drain: () => Promise<void>) {
  const closed = Promise.all(listeners.map((listener) => listener.close()))
  function closeIdle() {
    for (const listener of listeners) listener.server.closeIdleConnections()
  }
  closeIdle()
  const sweep = setInterval(closeIdle, 100)
  const cut = setTimeout(() => {
    listeners[0]?.log.warn({ timeoutMs: DRAIN_MS }, 'SHUTDOWN_CONNECTIONS_CUT')
    for (const listener of listeners) listener.server.closeAllConnections()
  }, DRAIN_MS)
  try {
    await drain()
    await closed
  } finally {
    clearInterval(sweep)
    clearTimeout(cut)
  }
}
