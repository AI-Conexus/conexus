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

/**
 * The kit's name with the connector prefix; when another table of the company has it, the
 * connection's name goes between them, cut so the whole is still a lake name (T.16); when that one
 * is taken too, or the connection's name has no letter or digit to give, a number ends it.
 */
export function suggestedLakeName(
  input: Readonly<{
    connector: string
    table: TableName
    connectionName: string
    taken: (name: string) => boolean
  }>,
): string {
  const prefix = tablePrefixOf(input.connector)
  const plain = lakeNameOf(prefix, input.table)
  if (!input.taken(plain)) return plain
  const named =
    longestLakeName(
      slugOf(input.connectionName),
      (part) => `${prefix}${part.replace(/_+$/, '')}_${input.table}`,
    ) ?? plain
  if (!input.taken(named)) return named
  for (let count = 2; ; count++) {
    const free = longestLakeName(named, (start) => `${start}_${count}`)
    if (free !== undefined && !input.taken(free)) return free
  }
}
