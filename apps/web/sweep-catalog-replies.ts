import type { LakeTableSummary, ListedFolder, TreatedTables } from '@conexus/hub-api'
import { LAKE_LAYERS, listLakeCatalog } from '@conexus/hub-api'
import type { Replies } from './layout-harness.ts'
import { catalogOf } from './src/hub/copies/test-catalog.ts'

const LAKE_READ =
  /^GET (\/api\/companies\/[^/]+)\/(?:lake-tables|data\/treated|lake-layers\/\w+\/folders)$/

/**
 * The catalog a state's lake replies make, for the states that say what the lake holds as tables,
 * treated tables and folders. A state that says the catalog itself keeps its own.
 */
export function withCatalog(replies: Replies): Replies {
  const companies = new Set(Object.keys(replies).flatMap((key) => LAKE_READ.exec(key)?.[1] ?? []))
  const derived = [...companies].map((path) => {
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
    const catalog = catalogOf({
      tables: held<LakeTableSummary[]>('lake-tables') ?? [],
      treated: held<TreatedTables>('data/treated') ?? null,
      made,
    })
    const reply = { status: listLakeCatalog.success.status, json: catalog }
    return [`GET ${path}/lake-catalog`, reply] as const
  })
  return { ...Object.fromEntries(derived), ...replies }
}
