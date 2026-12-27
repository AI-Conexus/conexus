// The one file of this program that knows what records and sends a trace (decision 0097; an import
// rule refuses the SDK anywhere else). The rest of the server speaks to the API (`trace.ts`).
import { context, trace } from '@opentelemetry/api'
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { registerInstrumentations } from '@opentelemetry/instrumentation'
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http'
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg'
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici'
import { defaultResource, resourceFromAttributes } from '@opentelemetry/resources'
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace'
import { BatchSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace'
import { readTracing } from '../config/tracing.ts'
import type { FailureLog } from '../failure.ts'
import { Failure, logFailure } from '../failure.ts'
import { TRACER_NAME } from './trace.ts'

export type { ReadableSpan }

/** A store that does not answer is given up on, well inside the shutdown's deadline. */
const EXPORT_TIMEOUT_MS = 2_000

/**
 * The attributes a span may leave with: the standard's names that carry a method, a status, a route
 * pattern, a host or a kind of error, and ours. A URL, a query string, SQL text, a header, an error
 * sentence and a parameter are on no list, so no library that adds one can send it (security S41).
 */
const ALLOWED = new Set([
  'http.request.method',
  'http.response.status_code',
  'http.route',
  'server.address',
  'server.port',
  'error.type',
  'db.system.name',
  'db.response.status_code',
  'conexus.company.id',
  'conexus.run.id',
  'conexus.aws.operation',
])

const SQL_VERB = /\b(SELECT|INSERT|UPDATE|DELETE|BEGIN|COMMIT|ROLLBACK|SET|WITH)\b/

/**
 * A name built from what is allowed: a library's span name may carry a database, a table or a
 * path, so it is never sent as it came.
 */
function nameOf(span: ReadableSpan): string {
  const method = String(span.attributes['http.request.method'] ?? 'HTTP')
  const route = span.attributes['http.route']
  switch (span.instrumentationScope.name) {
    case TRACER_NAME:
      return span.name
    case '@opentelemetry/instrumentation-http':
    case '@opentelemetry/instrumentation-undici':
      return route === undefined ? method : `${method} ${String(route)}`
    case '@opentelemetry/instrumentation-pg':
      return `db ${SQL_VERB.exec(span.name)?.[1] ?? 'query'}`
    default:
      return span.instrumentationScope.name
  }
}

/** The span as it leaves: the allowed attributes and name, its times and its ids. */
function allowListed(span: ReadableSpan): ReadableSpan {
  const attributes = Object.fromEntries(
    Object.entries(span.attributes).filter(([key]) => ALLOWED.has(key)),
  )
  return Object.create(span, {
    name: { value: nameOf(span), enumerable: true },
    attributes: { value: attributes, enumerable: true },
    events: { value: [], enumerable: true },
    links: { value: [], enumerable: true },
    status: { value: { code: span.status.code }, enumerable: true },
  })
}

/** What leaves: each span as its copy under the allow-list, and nothing else of it. */
function sending(exporter: SpanExporter): SpanExporter {
  return {
    export: (spans, done) => exporter.export(spans.map(allowListed), done),
    forceFlush: () => exporter.forceFlush?.() ?? Promise.resolve(),
    shutdown: () => exporter.shutdown(),
  }
}

function storeExporter(): SpanExporter {
  return new OTLPTraceExporter({
    timeoutMillis: EXPORT_TIMEOUT_MS,
    // The request's own deadline starts once connected: the socket's covers an address that never
    // answers. `keepAlive` is the package's default, which this object replaces.
    httpAgentOptions: { keepAlive: true, timeout: EXPORT_TIMEOUT_MS },
  })
}

let running: TracerProvider | undefined

/**
 * Sends what is left and stops. The SDK rejects when the store does not take the last batch: that
 * is reported and no more, for a lost trace is no failure of the Hub's shutdown.
 */
export async function stopTracing(log: FailureLog): Promise<void> {
  await running?.shutdown().catch((error: unknown) => {
    // Plain fields only (S41): the error carries the store's whole answer.
    const failure = new Failure('INTERNAL_UNEXPECTED', { cause: error })
    logFailure(log, failure, {}, 'TRACES_NOT_SENT')
  })
}

/**
 * Starts recording. It must run before `pg`, `node:http` users and `fetch` are loaded, so the
 * program starts it from `--import` (`tracing-register.ts`). No global propagator is set: an id
 * that comes from outside is ignored, and ours is never sent out. `exporter` is a test's.
 */
export function startTracing(
  options: Readonly<{ exporter?: SpanExporter }> = {},
): Readonly<{ flush: () => Promise<void> }> {
  const { stored } = readTracing()
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable())
  const exporter = options.exporter ?? (stored ? storeExporter() : undefined)
  const provider = new TracerProvider({
    resource: defaultResource().merge(resourceFromAttributes({ 'service.name': 'conexus-hub' })),
    spanProcessors:
      exporter === undefined ? [] : [new BatchSpanProcessor({ exporter: sending(exporter) })],
  })
  trace.setGlobalTracerProvider(provider)
  registerInstrumentations({
    tracerProvider: provider,
    instrumentations: [
      new HttpInstrumentation({
        requireParentforOutgoingSpans: true,
        ignoreIncomingRequestHook: (request) => request.url === '/api/health',
      }),
      new UndiciInstrumentation({ requireParentforSpans: true }),
      new PgInstrumentation({ requireParentSpan: true, ignoreConnectSpans: true }),
    ],
  })
  running = provider
  return { flush: () => provider.forceFlush() }
}
