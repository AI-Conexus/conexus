import type { CompanyId, PersonId, ProjectId, RowCount } from '@conexus/contracts'
import { AppTableName, ROW_COUNT_CAP } from '@conexus/contracts'
import { z } from 'zod'
import { quoted } from '../../platform/app-sql.ts'
import { Failure } from '../../platform/failure.ts'
import type { AppDatabaseDeps } from './app-database.ts'
import { readAppData } from './app-database.ts'

/** A column as the catalog names it. */
type AppColumn = { name: string }
/** A table the read login may read: the schema the catalog found it in, its columns in order, and its primary key's columns in key order, empty when it has none. */
export type AppTable = { schema: string; name: AppTableName; columns: AppColumn[]; key: string[] }
/** Why a look at the app's database gave nothing: it was silent, past its deadline, or too long a reply. */
export type AppDataFailed = {
  kind: 'FAILED'
  code: 'APP_DATA_UNAVAILABLE' | 'APP_DATA_TIMEOUT' | 'APP_DATA_TOO_LARGE'
}
/** What a look at the app's tables gives: no app, the tables, or the app's database silent. */
export type AppTablesRead =
  | { kind: 'NO_APP' }
  | { kind: 'TABLES'; tables: AppTable[] }
  | AppDataFailed

export type AppReadInput = {
  scope: { companyId: CompanyId; personId: PersonId }
  projectId: ProjectId
  signal: AbortSignal
}

/**
 * The tables of the read login's schema with their columns and primary key, from the catalog. The
 * ledger of the migrations is listed by `pg_class` but the login holds no `SELECT` on it, which
 * `has_table_privilege` filters (`information_schema.columns` hides it too, but shows no key to a
 * login that only reads).
 */
const CATALOG_SQL = `select n.nspname::text, c.relname,
  (select coalesce(jsonb_agg(jsonb_build_object('name', a.attname) order by a.attnum), '[]')
     from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped),
  (select coalesce(array_agg(a.attname::text order by array_position(i.indkey::int2[], a.attnum)), '{}')
     from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
    where i.indrelid = c.oid and i.indisprimary)
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = current_schema() and c.relkind in ('r', 'p')
  and has_table_privilege(c.oid, 'SELECT')`

const CatalogRow = z.tuple([
  z.string(),
  AppTableName,
  z.array(z.object({ name: z.string() })),
  z.array(z.string()),
])

async function catalogOf(
  deps: AppDatabaseDeps,
  input: AppReadInput,
  statement: { text: string; values?: string[] },
): Promise<AppTablesRead> {
  const read = await readAppData(deps, { ...input, statement })
  switch (read.kind) {
    case 'FAILED':
      return read.code === 'APP_DATA_NO_APP'
        ? { kind: 'NO_APP' }
        : { kind: 'FAILED', code: read.code }
    case 'REFUSED':
      throw new Failure('INTERNAL_UNEXPECTED', {
        details: { reason: 'APP_TABLES_UNREADABLE', answer: read.kind },
      })
    case 'ROWS': {
      const rows = z.array(CatalogRow).safeParse(read.rows)
      if (!rows.success) {
        throw new Failure('INTERNAL_UNEXPECTED', {
          details: { reason: 'APP_TABLES_UNREADABLE', answer: 'SHAPE' },
          cause: rows.error,
        })
      }
      return {
        kind: 'TABLES',
        tables: rows.data.map(([schema, name, columns, key]) => ({ schema, name, columns, key })),
      }
    }
    default:
      return read satisfies never
  }
}

/** Every table of the app in name order, or no app, or its database silent. */
export function appTablesOf(deps: AppDatabaseDeps, input: AppReadInput): Promise<AppTablesRead> {
  return catalogOf(deps, input, { text: `${CATALOG_SQL} order by c.relname` })
}

/** What a look at one table gives: the table, or `NONE` when the catalog has none the login may read. */
export type AppTableRead =
  | { kind: 'TABLE'; table: AppTable }
  | { kind: 'NONE' }
  | { kind: 'NO_APP' }
  | AppDataFailed

/** One table of the app by its name, or `NONE` when the catalog has none the login may read. */
export async function appTableOf(
  deps: AppDatabaseDeps,
  input: AppReadInput & { name: AppTableName },
): Promise<AppTableRead> {
  const found = await catalogOf(deps, input, {
    text: `${CATALOG_SQL} and c.relname = $1`,
    values: [input.name],
  })
  if (found.kind !== 'TABLES') return found
  const [table] = found.tables
  return table === undefined ? { kind: 'NONE' } : { kind: 'TABLE', table }
}

const Counted = z.array(z.tuple([z.coerce.number().int(), z.coerce.number().int()]))

/**
 * How many rows each table has, in the order given, up to one past the cap, which says "over". A
 * read that fails leaves every table unknown, never zero; a reply of the wrong shape is ours to
 * fix, so it throws.
 */
export async function rowCountsOf(
  deps: AppDatabaseDeps,
  input: AppReadInput & { tables: readonly Pick<AppTable, 'schema' | 'name'>[] },
): Promise<RowCount[]> {
  const { tables, ...rest } = input
  const unknown = tables.map((): RowCount => ({ kind: 'UNKNOWN' }))
  if (tables.length === 0) return unknown
  const text = tables
    .map(
      ({ schema, name }, at) =>
        `select ${at}, (select count(*)::int from (select 1 from ${quoted(schema)}.${quoted(name)} limit $1) s)`,
    )
    .join(' union all ')
  const read = await readAppData(deps, {
    ...rest,
    statement: { text, values: [ROW_COUNT_CAP + 1] },
  })
  if (read.kind !== 'ROWS') return unknown
  const counted = Counted.safeParse(read.rows)
  if (!counted.success) {
    throw new Failure('INTERNAL_UNEXPECTED', {
      details: { reason: 'APP_COUNTS_UNREADABLE', answer: 'SHAPE' },
      cause: counted.error,
    })
  }
  const rows = new Map(counted.data)
  return unknown.map((fallback, at): RowCount => {
    const n = rows.get(at)
    if (n === undefined) return fallback
    return n > ROW_COUNT_CAP ? { kind: 'OVER' } : { kind: 'EXACT', rows: n }
  })
}
