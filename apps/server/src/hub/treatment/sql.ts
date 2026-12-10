import { TableRef } from '@conexus/hub-api'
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

/** The tables the query reads, by area and name, and where each is written; or the first one written without its area. */
function inputsOf(
  sql: string,
): Readonly<{ inputs: ReadonlyMap<string, TableRef>; reads: TableRead[] }> | string {
  // `getAllEntities` parses again without the library's error strategy and prints to the console on
  // a valid `join ... on true`, so the same collector walks the tree `parse` builds.
  const collector = new TrinoEntityCollector(sql, trino.getAllTokens(sql))
  trino.listen(collector, trino.parse(sql))
  const inputs = new Map<string, TableRef>()
  const reads: TableRead[] = []
  for (const entity of collector.getEntities()) {
    if (entity.entityContextType !== EntityContextType.TABLE) continue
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

/** Where a stored SQL, which `readModelSql` accepted, writes each table it reads. */
export function tableReadsOf(sql: string) {
  const read = readModelSql(sql)
  return read.kind === 'QUERY' ? read.reads : []
}

/**
 * The tables, as `area.name`, that a person's query names, for the Registro. None when it cannot be
 * read or when any name is written without its area; never a refusal, since the engine decides
 * what the person may read.
 */
export function tablesNamedIn(sql: string): readonly string[] {
  try {
    const [error] = trino.validate(sql)
    if (error !== undefined) return []
    const found = inputsOf(sql)
    if (typeof found === 'string') return []
    return [...found.inputs.keys()].sort()
  } catch {
    return []
  }
}
