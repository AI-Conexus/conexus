import type { CatalogTable, DataSources, LakeAnswer } from '@conexus/hub-api'
import type { LakeReads } from '../../platform/aws.ts'
import type { Principal } from '../access/public.ts'
import type { DataDeps } from './deps.ts'
import type { LakeView, ListedTable } from './lake-view.ts'
import { lakeViewOf, readsLake } from './lake-view.ts'

type Lake = DataSources['lake']
type LakeReadAnswer = Awaited<ReturnType<LakeReads['read']>>
type LakeReadOf = Parameters<LakeReads['read']>[2]

/** The most rows one read brings is U5's; one more than it is asked for here, to know there are more. */
const TABLE_LIMIT = 201
/** An unqualified name in a person's query reads this area. */
const DEFAULT_AREA = 'current'

/** What the engine answered, as the contract says it; a table it does not show is `NOT_IN_CATALOG` and the reconcile is the caller's. */
function answerOf(answered: LakeReadAnswer, copiedAt: string | null): LakeAnswer {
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
    case 'NOT_GRANTED':
      return { kind: answered.kind }
    default:
      return answered satisfies never
  }
}

/** The oldest time of the tables the query names that the catalog lists; null when it names none, or none has one. */
function oldestOf(named: readonly string[], listed: readonly ListedTable[]): string | null {
  const times = named.flatMap((name) => {
    const at = listed.find(({ table }) => table === name)?.copiedAt
    return at === null || at === undefined ? [] : [at]
  })
  return times.length === 0 ? null : (times.toSorted()[0] ?? null)
}

/**
 * The lake as the person reads it: each read goes through the reader role with their tags, and it is
 * the engine, by the marks in Lake Formation, that decides what they see. A table they may not read
 * answers as one that does not exist; one the catalog lists that the engine does not show asks the
 * marks to be made again, since they may have lagged behind the Hub's grants (criterion 27).
 */
export function lakeOf(deps: Pick<DataDeps, 'identity' | 'lake'>, principal: Principal): Lake {
  async function ask(
    view: LakeView,
    read: LakeReadOf,
    listed: readonly ListedTable[],
    copiedAt: string | null,
  ): Promise<LakeAnswer> {
    if (view.reading.kind === 'NOT_READY') return { kind: 'LAKE_NOT_READY' }
    const { at, tags } = view.reading
    const answered = await deps.lake.reads.read(at, tags, read)
    if (answered.kind === 'NOT_FOUND' && listed.length > 0) deps.lake.reconcile(principal.companyId)
    return answerOf(answered, copiedAt)
  }
  return {
    async table({ table, signal }: Readonly<{ table: CatalogTable; signal?: AbortSignal }>) {
      const view = await lakeViewOf(deps, principal)
      const listed = view.tables.find((each) => each.table === table.table)
      if (listed === undefined) return { kind: 'NOT_IN_CATALOG' }
      const sql = `select * from "${listed.name}" limit ${TABLE_LIMIT}`
      return ask(
        view,
        { verb: 'TABLE', database: listed.area, sql, signal },
        [listed],
        listed.copiedAt,
      )
    },
    async query({ sql, signal }) {
      if (!readsLake(principal)) return { kind: 'NOT_IN_CATALOG' }
      const view = await lakeViewOf(deps, principal)
      const named = deps.lake.named(sql)
      const listed = view.tables.filter(({ table }) => named.includes(table))
      return ask(
        view,
        { verb: 'QUERY', database: DEFAULT_AREA, sql, signal },
        listed,
        oldestOf(named, view.tables),
      )
    },
  }
}
