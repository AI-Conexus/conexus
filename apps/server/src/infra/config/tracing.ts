// What the program reads from its environment about tracing: the standard's own variables. It
// imports nothing, since it is read before the libraries recording watches are loaded.

/**
 * Asks the instrumentations for the standard's stable attribute names, and says whether a store is
 * named. With none, spans still give ids and go nowhere.
 */
export function readTracing(env: NodeJS.ProcessEnv = process.env): Readonly<{ stored: boolean }> {
  env.OTEL_SEMCONV_STABILITY_OPT_IN ??= 'http,database'
  const named = env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT ?? env.OTEL_EXPORTER_OTLP_ENDPOINT
  return { stored: named !== undefined && named !== '' }
}
