import type { LakeColumn } from '@conexus/hub-api'

/** What a result draws: bars of one text column by one number column, each by its position. */
export type ChartShape = { kind: 'BARS'; label: number; value: number } | { kind: 'NOT_DRAWABLE' }

// Athena's type names, before any "(p,s)". A date, a timestamp, a boolean or a list is neither.
const NUMBERS = new Set([
  'tinyint',
  'smallint',
  'integer',
  'bigint',
  'real',
  'float',
  'double',
  'decimal',
])
const TEXTS = new Set(['varchar', 'char', 'string'])

function baseType({ type }: LakeColumn): string {
  return type.toLowerCase().replace(/\(.*$/, '').trim()
}

export function chartShapeOf(columns: readonly LakeColumn[]): ChartShape {
  const label = columns.findIndex((column) => TEXTS.has(baseType(column)))
  const value = columns.findIndex((column) => NUMBERS.has(baseType(column)))
  if (columns.length !== 2 || label === -1 || value === -1) return { kind: 'NOT_DRAWABLE' }
  return { kind: 'BARS', label, value }
}

/**
 * Each row as one bar. Athena sends every cell as text; a number with no value stays null, which
 * draws no bar and is not a zero.
 */
export function barsOf(
  rows: readonly (readonly (string | null)[])[],
  at: { label: number; value: number },
): { label: string; value: number | null }[] {
  return rows.map((row) => {
    const cell = row[at.value] ?? null
    return { label: row[at.label] ?? '', value: cell === null ? null : Number(cell) }
  })
}
