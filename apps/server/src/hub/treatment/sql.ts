import type { LakeTableName } from '@conexus/contracts'
import { TableRef } from '@conexus/contracts'
import { z } from 'zod'
import type { Named } from '../../platform/failure.ts'
import {
  EntityContextType,
  TableDeclareType,
  TrinoEntityCollector,
  TrinoSQL,
} from './trino-parser.mjs'

/**
 * Where the SQL writes one table: `end` is exclusive. The parser counts code points; they equal the
 * UTF-16 units of the SQL a `QUERY` returns for every SQL `readModelSql` accepts.
 */
type TableRead = TableRef & Readonly<{ start: number; end: number }>

export type ModelSql =
  | Readonly<{ kind: 'QUERY'; sql: string; inputs: TableRef[]; reads: TableRead[] }>
  | Readonly<{
      kind: 'REFUSED'
      code:
        | 'TREATMENT_SQL_INVALID'
        | 'TREATMENT_SQL_NOT_A_QUERY'
        | 'TREATMENT_SQL_TEMPLATE'
        | 'TREATMENT_INPUT_UNQUALIFIED'
      detail: Pick<Named, 'position' | 'table'>
    }>

const trino = new TrinoSQL()
const JINJA = /\{[{%#]/
const A_QUERY = /^(select|with)\b/i
const AREA_AND_TABLE = /^("?)(\w+)\1\.("?)(\w+)\3$/
const ONE_QUOTED_NAME = /^(?:"(?:[^"]|"")*"|`(?:[^`]|``)*`)$/

function refused(
  code: Extract<ModelSql, { kind: 'REFUSED' }>['code'],
  detail: Pick<Named, 'position' | 'table'> = {},
): ModelSql {
  return { kind: 'REFUSED', code, detail }
}

function tableRefOf(written: string): TableRef | undefined {
  const [, , layer, , table] = AREA_AND_TABLE.exec(written.toLowerCase()) ?? []
  return TableRef.safeParse({ layer, table }).data
}

/** dbt-athena writes the SQL last, after `as`: a final `;` would end the statement it builds. */
function withoutEnd(sql: string, statement: Readonly<{ text: string; endIndex: number }>) {
  if (!statement.text.endsWith(';')) return sql
  return sql.slice(0, statement.endIndex) + sql.slice(statement.endIndex + 1)
}

function tableEntitiesOf(sql: string) {
  // `getAllEntities` parses again without the library's error strategy and prints to the console on
  // a valid `join ... on true`, so the same collector walks the tree `parse` builds.
  const collector = new TrinoEntityCollector(sql, trino.getAllTokens(sql))
  trino.listen(collector, trino.parse(sql))
  return collector
    .getEntities()
    .filter((entity) => entity.entityContextType === EntityContextType.TABLE)
}

/** The tables the query reads, by area and name, and where each is written; or the first one written without its area. */
function inputsOf(
  sql: string,
): Readonly<{ inputs: ReadonlyMap<string, TableRef>; reads: TableRead[] }> | string {
  const inputs = new Map<string, TableRef>()
  const reads: TableRead[] = []
  for (const entity of tableEntitiesOf(sql)) {
    // The collector binds a CTE by its unquoted text, so a CTE named "raw.x" would pass the real
    // table raw.x off as itself.
    const dottedName = ONE_QUOTED_NAME.test(entity.text) && entity.text.includes('.')
    const declared = 'declareType' in entity ? entity.declareType : undefined
    if (!dottedName && declared === TableDeclareType.EXPRESSION) continue
    const input = tableRefOf(entity.text)
    if (input === undefined) return entity.text
    inputs.set(`${input.layer}.${input.table}`, input)
    reads.push({ ...input, start: entity.position.startIndex, end: entity.position.endIndex + 1 })
  }
  return { inputs, reads }
}

export function readModelSql(sql: string): ModelSql {
  if (JINJA.test(sql)) return refused('TREATMENT_SQL_TEMPLATE')
  const [error] = trino.validate(sql)
  if (error !== undefined) {
    const position = { line: error.startLine, column: error.startColumn }
    return refused('TREATMENT_SQL_INVALID', { position })
  }
  const [statement, second] = trino.splitSQLByStatement(sql) ?? []
  if (statement === undefined || second !== undefined || !A_QUERY.test(statement.text)) {
    return refused('TREATMENT_SQL_NOT_A_QUERY')
  }
  const found = inputsOf(sql)
  if (typeof found === 'string') return refused('TREATMENT_INPUT_UNQUALIFIED', { table: found })
  const sorted = [...found.inputs].sort(([a], [b]) => a.localeCompare(b))
  return {
    kind: 'QUERY',
    sql: withoutEnd(sql, statement),
    inputs: sorted.map(([, input]) => input),
    reads: found.reads,
  }
}

/**
 * The tables a person's query names, by layer and name; a name written without its layer is
 * `bronze`'s, where the query reads it. None when the query cannot be read. Never a refusal: the
 * engine decides what the person reads, and this only narrows the session and fills the record.
 */
export function tablesNamedIn(sql: string): TableRef[] {
  try {
    if (trino.validate(sql).length > 0) return []
    const named = tableEntitiesOf(sql).flatMap((entity) => {
      if ('declareType' in entity && entity.declareType === TableDeclareType.EXPRESSION) return []
      const written = entity.text.includes('.') ? entity.text : `bronze.${unquoted(entity.text)}`
      const ref = tableRefOf(written)
      return ref === undefined ? [] : [ref]
    })
    const once = new Map(named.map((ref) => [`${ref.layer}.${ref.table}`, ref]))
    return [...once].sort(([a], [b]) => a.localeCompare(b)).map(([, ref]) => ref)
  } catch {
    // biome-ignore lint/plugin: C53 ceiling; an unreadable query names no table by design, and telling a parser defect from it changes behaviour (audit LK-8)
    return []
  }
}

/** Where a stored SQL, which `readModelSql` accepted, writes each table it reads. */
export function tableReadsOf(sql: string) {
  const read = readModelSql(sql)
  return read.kind === 'QUERY' ? read.reads : []
}

const Entity = z.object({
  position: z.object({ startIndex: z.int() }),
  _alias: z.object({}).optional(),
})

function unquoted(written: string) {
  return written.replaceAll('"', '').toLowerCase()
}

/** A column written as `area.table.column`, which no alias answers to. */
function qualifiesAColumnWithItsArea(sql: string, { layer, table }: TableRef) {
  const words = trino
    .getAllTokens(sql)
    .filter((token) => token.channel === 0)
    .map((token) => unquoted(token.text ?? ''))
  return words.some(
    (word, at) =>
      word === layer && words[at + 1] === '.' && words[at + 2] === table && words[at + 3] === '.',
  )
}

/**
 * The SQL with each read of `from` naming `to` and not one other character changed. A read with no
 * alias takes the old name as one, the name it already answered to, so a column qualified by it
 * still resolves. Null where that cannot hold: a column qualified with the area too, or a read
 * after which an alias is not valid SQL (time travel).
 */
export function renamedReads(sql: string, from: TableRef, to: LakeTableName): string | null {
  const reads = tableReadsOf(sql).filter(
    (read) => read.layer === from.layer && read.table === from.table,
  )
  if (reads.length === 0) return sql
  if (qualifiesAColumnWithItsArea(sql, from)) return null
  const aliased = new Set(
    tableEntitiesOf(sql)
      .map((entity) => Entity.parse(entity))
      .filter((entity) => entity._alias !== undefined)
      .map((entity) => entity.position.startIndex),
  )
  let renamed = sql
  for (const read of reads.toSorted((a, b) => b.start - a.start)) {
    const written = sql.slice(read.start, read.end)
    const [, area, quote, name] = /^(.*\.)("?)(\w+)\2$/.exec(written) ?? []
    if (area === undefined) return null
    const alias = aliased.has(read.start) ? '' : ` AS ${quote}${name}${quote}`
    renamed = `${renamed.slice(0, read.start)}${area}${quote}${to}${quote}${alias}${renamed.slice(read.end)}`
  }
  return readModelSql(renamed).kind === 'QUERY' ? renamed : null
}
