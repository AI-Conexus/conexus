import { SpanType } from '@mastra/core/observability'
import { MastraStorageExporter, Observability } from '@mastra/observability'

/** The messages of a step the trace keeps whole. */
const MESSAGES_KEPT = 500

/**
 * A Mastra's traces, logs and metrics go to its own storage; Mastra adds its `SensitiveDataFilter` as the last span
 * processor by itself.
 */
export function observabilityOf(serviceName: string): Observability {
  return new Observability({
    configs: {
      default: {
        serviceName,
        exporters: [new MastraStorageExporter()],
        // One row per streamed chunk says nothing a step does not; Mastra's own platform exporter
        // drops them too (`@mastra/observability` 1.25.3, `DEFAULT_PLATFORM_SPAN_FILTER`).
        excludeSpanTypes: [SpanType.MODEL_CHUNK],
        // Mastra keeps the first 50 items of a list (`@mastra/observability` 1.25.3
        // `dist/index.js:208`): a long conversation's step would lose its newest messages,
        // the ones a provider refusal is about.
        serializationOptions: { maxArrayLength: MESSAGES_KEPT },
      },
    },
  })
}
