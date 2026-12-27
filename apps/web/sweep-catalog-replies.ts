import {
  getLakeTable,
  LAKE_LAYERS,
  LakeTableSummary,
  ListedFolder,
  listLakeCatalog,
  TreatedTables,
} from '@conexus/contracts'
import type { z } from 'zod'
import { catalogOf, tableViewOf } from './src/features/catalog/test-catalog.ts'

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
    function held<Schema extends z.ZodType>(read: string, schema: Schema) {
      const reply = replies[`GET ${path}/${read}`]
      return reply?.status === 200 ? schema.parse(reply.json) : undefined
    }
    const made = Object.fromEntries(
      LAKE_LAYERS.map((layer) => [
        layer,
        (held(`lake-layers/${layer}/folders`, ListedFolder.array()) ?? []).map(
          (folder) => folder.path,
        ),
      ]),
    )
    const lake = {
      tables: held('lake-tables', LakeTableSummary.array()) ?? [],
      treated: held('data/treated', TreatedTables) ?? null,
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
