import { CONNECTORS } from '@conexus/connectors'
import { SANKHYA_DISCOVERY, sankhyaFake } from '@conexus/connectors/testing'

export { SANKHYA_DISCOVERY, sankhyaFake }

/** The subjects the kit groups Sankhya's tables under. */
export const SANKHYA_GROUPS: ReadonlySet<string> = new Set(
  Object.keys(CONNECTORS.find((connector) => connector.id === 'sankhya')?.subjects ?? {}),
)

/** The connectors with Sankhya declaring one table, so its dictionary is one call. */
export const SANKHYA_ONE_TABLE = CONNECTORS.map((connector) =>
  connector.id === 'sankhya' && connector.tables !== undefined
    ? {
        ...connector,
        tables: { ...connector.tables, declared: connector.tables.declared.slice(0, 1) },
      }
    : connector,
)
