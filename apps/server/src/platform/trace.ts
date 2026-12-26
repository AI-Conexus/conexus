// What the Hub's code knows of tracing: the OpenTelemetry API, and nothing of the SDK that records
// and sends (`tracing-sdk.ts`, decision 0097). With no SDK started the API does nothing, so every
// function here is safe in a test or a command that starts none.
import { randomBytes } from 'node:crypto'
import {
  context,
  defaultTextMapGetter,
  defaultTextMapSetter,
  isSpanContextValid,
  ROOT_CONTEXT,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api'
import { W3CTraceContextPropagator } from '@opentelemetry/core'

export const TRACER_NAME = 'conexus'

// Used by name and never registered as the global one: an incoming `traceparent` is ignored and
// ours reaches no third party (security S41).
const w3c = new W3CTraceContextPropagator()

/** The trace id of the work in hand, which is its request's id; `undefined` outside any trace. */
export function currentTraceId(): string | undefined {
  const spanContext = trace.getActiveSpan()?.spanContext()
  return spanContext !== undefined && isSpanContextValid(spanContext)
    ? spanContext.traceId
    : undefined
}

/** An id of a trace's shape, for work that no span covers. */
export function newTraceId(): string {
  return randomBytes(16).toString('hex')
}

/**
 * Pino's `mixin`: the trace id on every line written inside a trace. A request's logger is already
 * bound to its own `traceId`, and a second field of that name would repeat the key.
 */
export function traceFields(
  _merge: object,
  _level: number,
  logger?: { bindings(): Record<string, unknown> },
): Record<string, string> {
  if (logger?.bindings().traceId !== undefined) return {}
  const traceId = currentTraceId()
  return traceId === undefined ? {} : { traceId }
}

/** The W3C `traceparent` of the work in hand, to keep beside work that ends later. */
export function currentTraceParent(): string | null {
  const carrier: { traceparent?: string } = {}
  w3c.inject(context.active(), carrier, defaultTextMapSetter)
  return carrier.traceparent ?? null
}

/**
 * Runs `work` with no trace around it. A loop or a timer started inside a request inherits the
 * request's context for as long as it lives, so each one starts here.
 */
export function outsideRequest<T>(work: () => T): T {
  return context.with(ROOT_CONTEXT, work)
}

/**
 * Runs `work` as one span of the trace `parent` names (a `traceparent` this Hub kept), or of a new
 * trace when there is none.
 */
export function inTrace<T>(
  parent: string | null,
  name: string,
  work: () => Promise<T>,
): Promise<T> {
  const from =
    parent === null
      ? ROOT_CONTEXT
      : w3c.extract(ROOT_CONTEXT, { traceparent: parent }, defaultTextMapGetter)
  return recorded(name, from, work)
}

/**
 * Runs `work` as a child span of the one in hand; with none in hand it only runs, so a background
 * poll leaves no trace of its own.
 */
export function inSpan<T>(
  name: string,
  attributes: Readonly<Record<string, string>>,
  work: () => Promise<T>,
): Promise<T> {
  if (currentTraceId() === undefined) return work()
  return recorded(name, context.active(), work, attributes)
}

/** The route's pattern on the request's span, never the path asked for. */
export function noteRoute(pattern: string | undefined): void {
  if (pattern !== undefined) trace.getActiveSpan()?.setAttribute('http.route', pattern)
}

/** Names what the work in hand is about on its span, under `conexus.`. */
export function noteOnSpan(attributes: Readonly<Record<`conexus.${string}`, string>>): void {
  trace.getActiveSpan()?.setAttributes(attributes)
}

function recorded<T>(
  name: string,
  from: ReturnType<typeof context.active>,
  work: () => Promise<T>,
  attributes: Readonly<Record<string, string>> = {},
): Promise<T> {
  return trace.getTracer(TRACER_NAME).startActiveSpan(name, { attributes }, from, async (span) => {
    try {
      return await work()
    } catch (error) {
      span.setStatus({ code: SpanStatusCode.ERROR })
      throw error
    } finally {
      span.end()
    }
  })
}
