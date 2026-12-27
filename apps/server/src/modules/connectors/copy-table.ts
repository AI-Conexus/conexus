import type { TableDeclaration, TableMode } from '@conexus/connectors'
import { listedOf, sourceOf, startDateLimits } from '@conexus/connectors'
import type { LocalizedText } from '@conexus/contracts'

/** A copied column's description as a screen shows it, from the column as the copy stored it. */
export type ColumnDescription = (
  column: Readonly<{ name: string; description: string | null }>,
) => LocalizedText | null

/**
 * A column the connector declares says its description in both languages, found by name whatever the
 * spelling; any other is the source's own stored text, the same in both.
 */
export function columnDescriptionOf({ columns }: TableDeclaration): ColumnDescription {
  const declared = new Map(
    columns.kind === 'DECLARED'
      ? columns.columns.map((column) => [column.name.toLowerCase(), column.description])
      : [],
  )
  return ({ name, description }) => {
    const own = declared.get(name.toLowerCase())
    if (own !== undefined) return own
    return description ? { 'pt-BR': description, en: description } : null
  }
}

/** How a table is read, as the contract shows it. */
type CopyMode =
  | Readonly<{ kind: 'CHANGED'; column: string; registry: boolean }>
  | Readonly<{ kind: 'WINDOW'; column: string }>
  | Readonly<{ kind: 'FULL' }>

/** One table the kit declares for the connection's connector, in the Hub's plain words. */
export type CopyTable = Readonly<{
  source: string
  /** The kit's name of the table, the part after the connector's prefix. */
  name: string
  label: LocalizedText
  description: LocalizedText
  columnDescription: ColumnDescription
  group: string
  mode: CopyMode
  /** Whether the start date limits it (`startDateLimits`). */
  limited: boolean
  /** The source of the table whose removed rows this one lists; null for any other table. */
  removesFrom: string | null
  /** A database table with no primary key; absent for the kit's. */
  keyless?: boolean
  /** A table the account has of its own, found by asking it; absent for a declared one. */
  account?: true
  /** A table of the account the source just listed: its place's name and its own, for the lake name. */
  path?: readonly [string, string]
  /** Where the source keeps it, kept when it is marked so a round asks that place alone. */
  place?: string
}>

function modeOf(mode: TableMode): CopyMode {
  switch (mode.kind) {
    case 'CHANGED':
      return { kind: 'CHANGED', column: mode.column, registry: mode.registry }
    case 'WINDOW':
      return { kind: 'WINDOW', column: mode.column }
    case 'FULL':
      return { kind: 'FULL' }
    default:
      return mode satisfies never
  }
}

export function tableOf(
  declaration: TableDeclaration,
  declared: readonly TableDeclaration[],
): CopyTable {
  const removed = listedOf(declared, declaration.name)?.table
  return {
    source: sourceOf(declaration),
    name: declaration.name,
    label: declaration.label,
    description: declaration.description,
    columnDescription: columnDescriptionOf(declaration),
    group: declaration.group,
    mode: modeOf(declaration.mode),
    limited: startDateLimits(declaration.mode),
    removesFrom: removed === undefined ? null : sourceOf(removed),
  }
}

/** A database table's name in the lake: its source in the lake's plain words, `schema_table` (F9). */
function databaseTableName(source: string): string {
  const plain = source
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[^a-z]+/, '')
    .slice(0, 40)
    .replace(/_+$/, '')
  return plain === '' ? 'tabela' : plain
}

/** A table the discovery found, as the copy offers it: read whole each round, no date, no list. */
export function databaseTableOf(
  found: Readonly<{ source: string; label: string; key: readonly string[] }>,
): CopyTable {
  const label = { 'pt-BR': found.label, en: found.label }
  return {
    source: found.source,
    name: databaseTableName(found.source),
    label,
    description: { 'pt-BR': 'Tabela do banco.', en: 'A table of the database.' },
    columnDescription: ({ description }) =>
      description ? { 'pt-BR': description, en: description } : null,
    group: found.source.split('__', 1)[0] ?? '',
    mode: { kind: 'FULL' },
    limited: false,
    removesFrom: null,
    keyless: found.key.length === 0,
  }
}
