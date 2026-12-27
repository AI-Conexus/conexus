import { classifyProviderError, providerRequestId } from '@mastra/core/error'
import type { LoggerAdapterContext } from '@mastra/core/logger'
import { buildLogRecordData, exportTrackedException, MastraLogger } from '@mastra/core/logger'
import type { FailureLog, Scalar } from '../../../infra/failure.ts'
import { causeChain } from '../../../infra/failure.ts'

/** Mastra's closed reading of a provider's failure and the provider's request id (security S41). */
function providerFieldsOf(error: unknown): Record<string, Scalar> {
  const fields: Record<string, Scalar> = {}
  const kind = classifyProviderError(error)
  if (kind !== 'unknown') fields.kind = kind
  const requestId = providerRequestId(error)
  if (requestId !== undefined) fields.requestId = requestId
  return fields
}

/**
 * The scalars of what Mastra logs with a message: the error's name, its provider status, its
 * system code and Mastra's own error id, along the cause chain, and `providerFieldsOf` (security S41).
 */
function fieldsOf(args: unknown[]): Record<string, Scalar> {
  const fields: Record<string, Scalar> = {}
  for (const arg of args) {
    const start: unknown = arg instanceof Error ? arg : Object(arg).error
    Object.assign(fields, providerFieldsOf(start), fields)
    for (const found of causeChain(start)) {
      if (!(found instanceof Error)) break
      fields.name ??= found.name
      const status = Reflect.get(found, 'statusCode') ?? Reflect.get(found, 'status')
      if (typeof status === 'number') fields.status ??= status
      const code = Reflect.get(found, 'code')
      if (typeof code === 'string') fields.code ??= code
      const id = Reflect.get(found, 'id')
      if (typeof id === 'string') fields.mastra ??= id
    }
  }
  return fields
}

/**
 * Mastra's logger, made of the program's (code C50): its warnings and errors reach our log with
 * scalar fields only, never its message, which may carry a provider's answer or a person's text
 * (security S41). Its debug and info lines are dropped. Through Mastra's adapter hook the same
 * warnings and errors go to the trace whole (decision 0068), and our line carries the trace's ids.
 */
export class HubLogger extends MastraLogger {
  readonly #log: FailureLog
  #observability: LoggerAdapterContext | undefined

  constructor(log: FailureLog) {
    super({ name: 'builder', level: 'warn' })
    this.#log = log
  }

  __attachObservability(context: LoggerAdapterContext): void {
    this.#observability = context
  }

  debug(): void {
    return
  }

  info(): void {
    return
  }

  warn(message: string, ...args: unknown[]): void {
    this.#log.info({ source: 'mastra', ...fieldsOf(args), ...this.#traceIds() }, 'MASTRA_WARNING')
    this.#export('warn', message, args)
  }

  error(message: string, ...args: unknown[]): void {
    this.#log.error({ source: 'mastra', ...fieldsOf(args), ...this.#traceIds() }, 'MASTRA_ERROR')
    this.#export('error', message, args)
  }

  trackException(error: Error): void {
    this.#log.error({ source: 'mastra', ...fieldsOf([error]), ...this.#traceIds() }, 'MASTRA_ERROR')
    exportTrackedException(this.#observability, error)
  }

  #traceIds() {
    return this.#observability?.options.correlation
      ? this.#observability.resolveTraceFields()
      : undefined
  }

  #export(level: 'warn' | 'error', message: string, args: unknown[]): void {
    if (this.#observability?.options.export) {
      this.#observability.getLogSink()?.[level](message, buildLogRecordData(args))
    }
  }
}
