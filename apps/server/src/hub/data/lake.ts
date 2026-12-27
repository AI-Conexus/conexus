import type { DataSources, LakeAnswer, TableRef } from '@conexus/contracts'
import type { LakeQueryAnswer, ReadScreen } from '../../infra/aws/aws.ts'
import type { Principal } from '../../modules/access/index.ts'
import type { DataDeps } from './deps.ts'
import type { LakeRead, LakeView, ListedTable } from './lake-view.ts'
import { lakeViewOf, readerAccessOf, readsLake } from './lake-view.ts'

/** One more than the rows a read brings, to know there are more. */
const TABLE_LIMIT = 201
/** An unqualified name in a person's query reads this layer. */
const DEFAULT_LAYER = 'bronze'
/** A query whose tables do not fit one session policy, however narrowed. */
const TOO_MANY_TABLES = 'The query names too many tables to read at once: read fewer tables.'

type Asked = Readonly<{ read: LakeRead; database: string; sql: string; signal?: AbortSignal }>

function answerOf(answered: LakeQueryAnswer, copiedAt: string | null): LakeAnswer {
  switch (answered.kind) {
    case 'ROWS': {
      const { columns, rows, more } = answered
      return {
        kind: 'ROWS',
        columns: [...columns],
        rows: rows.map((row) => [...row]),
        more,
        copiedAt,
      }
    }
    case 'NOT_FOUND':
      return { kind: 'NOT_IN_CATALOG' }
    case 'QUERY_REFUSED':
      return { kind: 'QUERY_REFUSED', message: answered.message }
    case 'BUSY':
      return { kind: 'BUSY', waitMs: null }
    case 'DEADLINE':
    case 'UNREACHABLE':
      return { kind: answered.kind }
    default:
      return answered satisfies never
  }
}

/** The oldest copy time of the tables the query names that the catalog lists; null when none has one. */
function oldestOf(named: readonly TableRef[], tables: readonly ListedTable[]): string | null {
  const times = named.flatMap(({ layer, table }) => {
    const at = tables.find((each) => each.table === `${layer}.${table}`)?.copiedAt
    return at === null || at === undefined ? [] : [at]
  })
  return times.toSorted()[0] ?? null
}

/**
 * The lake as the person reads it: each read enters the reader role with their reach as its session
 * policy, so the engine refuses whatever the reach leaves out, whoever wrote the SQL. A person whose
 * marks cover nothing reads nothing.
 */
export function lakeOf(
  deps: Pick<DataDeps, 'identity' | 'lake'>,
  principal: Principal,
  screen: ReadScreen,
): DataSources['lake'] {
  async function ask(view: LakeView, asked: Asked, copiedAt: string | null): Promise<LakeAnswer> {
    if (view.reading.kind === 'NOT_READY') return { kind: 'LAKE_NOT_READY' }
    const { at, reach } = view.reading
    if (reach.kind === 'SOME' && reach.containers.length === 0) return { kind: 'NOT_IN_CATALOG' }
    const entry = readerAccessOf(reach, asked.read)
    if (entry.kind === 'QUERY_REFUSED') return { kind: 'QUERY_REFUSED', message: TOO_MANY_TABLES }
    const { database, sql, signal } = asked
    const read = { screen, verb: asked.read.kind, database, sql, signal }
    return answerOf(
      await deps.lake.reads.read(at, principal.personId, entry.access, read),
      copiedAt,
    )
  }
  return {
    async table({ table, signal }) {
      const view = await lakeViewOf(deps, principal)
      const found = view.tables.find((each) => each.table === table.table)
      if (found === undefined) return { kind: 'NOT_IN_CATALOG' }
      const { area: layer, name } = found
      const sql = `select * from "${name}" limit ${TABLE_LIMIT}`
      const read = { kind: 'TABLE', layer, name } as const
      return ask(view, { read, database: layer, sql, signal }, found.copiedAt)
    },
    async query({ sql, signal }) {
      if (!readsLake(principal)) return { kind: 'NOT_IN_CATALOG' }
      const view = await lakeViewOf(deps, principal)
      const named = deps.lake.named(sql)
      const read = { kind: 'QUERY', named } as const
      return ask(view, { read, database: DEFAULT_LAYER, sql, signal }, oldestOf(named, view.tables))
    },
  }
}
