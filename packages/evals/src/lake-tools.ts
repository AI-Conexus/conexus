import { createTool } from '@mastra/core/tools'
import { z } from 'zod'
import type { LakePort } from './lake.ts'
import { HubRefused } from './lake.ts'

/** What went wrong with the lake during one turn, for the driver to class the turn (never the model's miss). */
export type LakeEvent = 'LAKE_NOT_READY' | 'DEADLINE' | 'BUSY_GAVE_UP'

export type GuardedLake = LakePort & {
  /** The events seen since the last call, then forgets them. */
  take(): LakeEvent[]
}

const BUSY_LIMIT = 8
const ROWS_SHOWN = 50

/**
 * The lake as an agent's tools use it. The Hub holds a person to 30 reads a minute: a `BUSY` answer (or the
 * route's 429) is waited out and read again, so the agent never meets a limit it would answer differently from a
 * person. A `DEADLINE` or a lake not ready is noted for the driver; the model still sees the answer.
 */
export function guardLake(
  lake: LakePort,
  options: { wait?: (ms: number) => Promise<void> } = {},
): GuardedLake {
  const wait = options.wait ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
  let events: LakeEvent[] = []
  function readOnce(lake_: LakePort, request: Parameters<LakePort['read']>[0]) {
    return lake_.read(request).catch((error: unknown) => {
      if (error instanceof HubRefused && error.status === 429) {
        return { kind: 'BUSY' as const, waitMs: null }
      }
      throw error
    })
  }
  function note(kind: string): void {
    if (kind === 'DEADLINE' || kind === 'LAKE_NOT_READY') events.push(kind)
  }
  return {
    describe: () => lake.describe(),
    async read(request) {
      let answer = await readOnce(lake, request)
      for (let busy = 0; answer.kind === 'BUSY' && busy < BUSY_LIMIT; busy += 1) {
        await wait(answer.waitMs ?? 8000)
        answer = await readOnce(lake, request)
      }
      if (answer.kind === 'BUSY') events.push('BUSY_GAVE_UP')
      note(answer.kind)
      return answer
    },
    take() {
      const seen = events
      events = []
      return seen
    },
  }
}

/** The two verbs of the contract `CompanyData`, as the Hub serves them: describe and read. */
export function lakeTools(lake: LakePort) {
  const data_describe = createTool({
    id: 'data_describe',
    description:
      'Describes the lake of the company: the tables you can read, and the columns of one table. Queries are in Trino (Athena).',
    inputSchema: z.object({
      table: z.string().optional().describe('Full name as the catalog lists it, area and table'),
    }),
    execute: async ({ table }) => {
      const described = await lake.describe()
      if (described.kind !== 'CATALOG') return described
      if (!table)
        return { dialect: described.dialect, tables: described.tables.map((entry) => entry.table) }
      return (
        described.tables.find(
          (entry) => entry.table === table || entry.table.endsWith(`.${table}`),
        ) ?? { kind: 'NOT_IN_CATALOG' }
      )
    },
  })
  const data_read = createTool({
    id: 'data_read',
    description:
      'Runs a read-only query (SELECT, Trino) on the lake of the company and returns up to 50 rows. Prefer aggregations to loose rows.',
    inputSchema: z.object({ sql: z.string().min(1).max(4000) }),
    execute: async ({ sql }) => {
      const answer = await lake.read({ kind: 'QUERY', sql })
      if (answer.kind !== 'ROWS') return answer
      return {
        kind: 'ROWS',
        columns: answer.columns.map((column) => column.name),
        rows: answer.rows.slice(0, ROWS_SHOWN),
        more: answer.more || answer.rows.length > ROWS_SHOWN,
        copiedAt: answer.copiedAt,
      }
    },
  })
  return { data_describe, data_read }
}
