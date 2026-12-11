import { z } from 'zod'
import type { LocalizedText } from './text.ts'

/** `LAKE_TABLE_NAME_PATTERN` of the app contract, which the kit does not import: a test keeps the two equal. */
export const LAKE_NAME_PATTERN =
  /^(?=.{1,60}$)[a-z][a-z0-9]*(?:_[a-z0-9]+)*(?:__[a-z][a-z0-9]*(?:_[a-z0-9]+)*){0,2}$/

/** The suggested lake name after the connector prefix: Portuguese, snake_case (NT2; a suggestion, founder 2026-11-23). */
export const TableName = z
  .string()
  // no `__`, which separates a lake name's folders
  .regex(/^(?=.{1,40}$)[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/)
  .brand('TableName')
export type TableName = z.infer<typeof TableName>

export const LakeTableName = z.string().regex(LAKE_NAME_PATTERN).brand('LakeTableName')
export type LakeTableName = z.infer<typeof LakeTableName>

export type TreatedCast = 'KEEP' | 'TEXT' | 'INTEGER' | 'DATE' | 'TIMESTAMP'

export type TreatedColumn = Readonly<{
  column: string
  as: string
  cast: TreatedCast
}>

export type TreatedTestLevel = 'BLOCK' | 'WARN'

export const TreatedTestId = z
  .string()
  // no `__`: the Hub names a test's node `<model>__<id>`, and a second `__` would make two names collide
  .regex(/^(?!.*__)[a-z][a-z0-9_]{0,79}$/)
  .brand('TreatedTestId')
export type TreatedTestId = z.infer<typeof TreatedTestId>

// the columns are the mold's `as`
export type TreatedTest =
  | Readonly<{ id: TreatedTestId; level: TreatedTestLevel; kind: 'NOT_NULL'; column: string }>
  | Readonly<{
      id: TreatedTestId
      level: TreatedTestLevel
      kind: 'UNIQUE'
      columns: readonly string[]
    }>
  | Readonly<{
      id: TreatedTestId
      level: TreatedTestLevel
      kind: 'ACCEPTED_VALUES'
      column: string
      values: readonly string[]
    }>
  | Readonly<{
      id: TreatedTestId
      level: TreatedTestLevel
      kind: 'RELATIONSHIP'
      column: string
      to: Readonly<{ table: TableName; column: string }>
    }>

export type TreatedTable = Readonly<{
  description: LocalizedText
  columns: readonly TreatedColumn[]
  tests?: readonly TreatedTest[]
}>

// an Iceberg table takes a timestamp at the microsecond only
const SQL_TYPES: Readonly<Record<Exclude<TreatedCast, 'KEEP'>, string>> = {
  TEXT: 'VARCHAR',
  INTEGER: 'INTEGER',
  DATE: 'DATE',
  TIMESTAMP: 'TIMESTAMP(6)',
}

/** The one owner of a treated table's SELECT: it reads "bronze"."<name>", with no filter and no join. */
export function treatedSelect(lakeName: LakeTableName, treated: TreatedTable): string {
  const columns = treated.columns.map(({ column, as, cast }) => {
    const read = cast === 'KEEP' ? `"${column}"` : `CAST("${column}" AS ${SQL_TYPES[cast]})`
    return `  ${read} AS "${as}"`
  })
  return `SELECT\n${columns.join(',\n')}\nFROM "bronze"."${lakeName}"`
}

/**
 * The one owner of a mold's tests: the key's, then the declared ones. The key's are one NOT_NULL per
 * key column and one UNIQUE over the key, named by the `as` of the mold column that reads the key
 * column, ignoring case. A key column the mold does not read gives none: the conformance refuses it.
 * No MATCH: a mold reads "bronze" with no filter or join, so it holds by construction.
 */
export function moldTests(
  declaration: Readonly<{ key: readonly string[]; treated?: TreatedTable }>,
): readonly TreatedTest[] {
  const { treated, key } = declaration
  if (treated === undefined) return []
  const named = key.flatMap((column) => {
    const read = treated.columns.find((each) => each.column.toLowerCase() === column.toLowerCase())
    return read === undefined ? [] : [read.as]
  })
  const notNull = named.map(
    (as): TreatedTest => ({
      id: TreatedTestId.parse(`chave_nao_vazia_${as}`),
      level: 'BLOCK',
      kind: 'NOT_NULL',
      column: as,
    }),
  )
  const unique: TreatedTest = {
    id: TreatedTestId.parse('chave_unica'),
    level: 'BLOCK',
    kind: 'UNIQUE',
    columns: named,
  }
  return [...notNull, unique, ...(treated.tests ?? [])]
}
