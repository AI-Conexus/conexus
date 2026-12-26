// The lake names a declared table takes: the connector's prefix, and the suggestion when one is taken.
import type { TableName } from './tables-treated.ts'
import { LakeTableName } from './tables-treated.ts'

/** The longest connector prefix a lake name takes: `mercado_livre__` has 15. */
export const PREFIX_MAX = 21

/** `mercado-livre` gives `mercado_livre__`, the connector's folder in the lake: its id with `-` as `_`. */
export function tablePrefixOf(connector: string): string {
  return `${connector.replaceAll('-', '_')}__`
}

/** The prefix plus the name; throws when the two are no lake name (LAKE_NAME_PATTERN, T.16). */
export function lakeNameOf(prefix: string, name: string): LakeTableName {
  return LakeTableName.parse(`${prefix}${name}`)
}

/** A name a person typed as a part of a lake or column name: lower case, no accent, `_` between words. */
export function slugOf(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function longestLakeName(
  text: string,
  nameOn: (start: string) => string,
): LakeTableName | undefined {
  for (let end = text.length; end > 0; end--) {
    const named = LakeTableName.safeParse(nameOn(text.slice(0, end)))
    if (named.success) return named.data
  }
  return undefined
}

/** A part of a path as a part of a lake name: it starts with a letter and is never empty. */
function segmentOf(text: string, max: number): string {
  const slug = slugOf(text)
  const lettered = /^[a-z]/.test(slug) ? slug : `c_${slug}`
  return (slug === '' ? 'tabela' : lettered).slice(0, max).replace(/_+$/, '')
}

/** The most a folder of an account table's name takes, so the table's own name keeps room. */
const FOLDER_MAX = 22

/** `google_drive__precos__atual`: the place as a folder of the connector's, the table in it. */
function folderedName(prefix: string, [place, table]: readonly [string, string]): LakeTableName {
  const folder = segmentOf(place, FOLDER_MAX)
  return lakeNameOf(
    prefix,
    `${folder}__${segmentOf(table, 60 - prefix.length - folder.length - 2)}`,
  )
}

/**
 * The kit's name with the connector prefix; a table of the account takes its place as a folder.
 * When another table of the company has it, the connection's name goes between them, cut so the
 * whole is still a lake name (T.16); when that one is taken too, the table has a folder of its own,
 * or the connection's name has no letter or digit to give, a number ends it.
 */
export function suggestedLakeName(
  input: Readonly<{
    connector: string
    table: TableName
    connectionName: string
    taken: (name: string) => boolean
    /** A table of the account: its place's name and its own (`AccountTable.path`). */
    path?: readonly [string, string] | undefined
  }>,
): string {
  const prefix = tablePrefixOf(input.connector)
  const { path, table } = input
  const plain = path === undefined ? lakeNameOf(prefix, table) : folderedName(prefix, path)
  if (!input.taken(plain)) return plain
  const named =
    path === undefined
      ? (longestLakeName(
          slugOf(input.connectionName),
          (part) => `${prefix}${part.replace(/_+$/, '')}_${table}`,
        ) ?? plain)
      : plain
  if (!input.taken(named)) return named
  for (let count = 2; ; count++) {
    const free = longestLakeName(named, (start) => `${start}_${count}`)
    if (free !== undefined && !input.taken(free)) return free
  }
}
