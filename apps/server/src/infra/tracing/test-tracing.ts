// Records what the Hub would send, for the tests of tracing. Importing this file starts recording,
// so a test imports it first and loads what it watches after, as `--import` does in the program.
import type { ReadableSpan } from './tracing-sdk.ts'
import { startTracing } from './tracing-sdk.ts'

export type { ReadableSpan }

/** Every span as it would leave the Hub, under the allow-list. */
export const exported: ReadableSpan[] = []

export const tracing = startTracing({
  exporter: {
    export: (spans, done) => {
      exported.push(...spans)
      done({ code: 0 })
    },
    shutdown: async () => undefined,
  },
})

export const trace = await import('./trace.ts')
export const http = await import('../http/http.ts')
export const { Failure } = await import('../failure.ts')
