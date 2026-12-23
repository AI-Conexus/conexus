import type { LakeTableSummary, ListedFolder, TreatedTables } from '@conexus/hub-api'
import { getLakeTable, LAKE_LAYERS, listLakeCatalog } from '@conexus/hub-api'
import { catalogOf, tableViewOf } from './src/hub/copies/test-catalog.ts'

const LAKE_READ =
  /^GET (\/api\/companies\/[^/]+)\/(?:lake-tables|data\/treated|lake-layers\/\w+\/folders)$/

/** What a reply says here; the harness's replies carry more, kept as given. */
type Answered = Readonly<{ status: number; json?: unknown }>

/**
 * The catalog and the one-table reads a state's lake replies make, for the states that say what the
 * lake holds as tables, treated tables and folders. A state that says one itself keeps its own.
 */
export function withCatalog<R extends Answered>(
  replies: Record<string, R>,
): Record<string, R | Answered> {
  const companies = new Set(Object.keys(replies).flatMap((key) => LAKE_READ.exec(key)?.[1] ?? []))
  const derived = [...companies].flatMap((path) => {
    function held<T>(read: string): T | undefined {
      const reply = replies[`GET ${path}/${read}`]
      return reply?.status === 200 ? (reply.json as T) : undefined
    }
    const made = Object.fromEntries(
      LAKE_LAYERS.map((layer) => [
        layer,
        (held<ListedFolder[]>(`lake-layers/${layer}/folders`) ?? []).map((folder) => folder.path),
      ]),
    )
    const lake = {
      tables: held<LakeTableSummary[]>('lake-tables') ?? [],
      treated: held<TreatedTables>('data/treated') ?? null,
    }
    const catalog = catalogOf({ ...lake, made })
    const reply = { status: listLakeCatalog.success.status, json: catalog }
    const views = catalog.tables.flatMap(({ layer, name }) => {
      const view = tableViewOf(lake, layer, name)
      if (view === null) return []
      const answered = { status: getLakeTable.success.status, json: view }
      return [[`GET ${path}/lake-layers/${layer}/tables/${name}`, answered] as const]
    })
    return [[`GET ${path}/lake-catalog`, reply] as const, ...views]
  })
  return { ...Object.fromEntries(derived), ...replies }
}
