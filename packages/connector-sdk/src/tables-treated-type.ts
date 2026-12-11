import type { TableColumnType } from './tables.ts'
import type { TreatedCast } from './tables-treated.ts'
import type { LocalizedText } from './text.ts'

/** What a copied column's type is called on screen: the one vocabulary (the founder, 2026-11-26), in both languages. */
const TYPE_WORDS = {
  text: { 'pt-BR': 'texto', en: 'text' },
  numeric: { 'pt-BR': 'número', en: 'number' },
  bigint: { 'pt-BR': 'número', en: 'number' },
  date: { 'pt-BR': 'data', en: 'date' },
  timestamp: { 'pt-BR': 'data e hora', en: 'date and time' },
  boolean: { 'pt-BR': 'verdadeiro ou falso', en: 'true or false' },
  json: { 'pt-BR': 'JSON', en: 'JSON' },
  binary: { 'pt-BR': 'binário', en: 'binary' },
} as const satisfies Record<TableColumnType, LocalizedText>

const COPIED_WORDS: ReadonlyMap<string, LocalizedText> = new Map(Object.entries(TYPE_WORDS))

/** The type each cast gives, in the copied columns' own names; the SELECT keeps `SQL_TYPES`. */
const CAST_TYPES = {
  TEXT: 'text',
  INTEGER: 'bigint',
  DATE: 'date',
  TIMESTAMP: 'timestamp',
} as const satisfies Record<Exclude<TreatedCast, 'KEEP'>, TableColumnType>

/** The type a treated column shows, in words: the copied column's when the cast keeps it, the cast's otherwise; null while the copied one is not known. */
export function treatedColumnType(
  cast: TreatedCast,
  copiedType: string | null,
): LocalizedText | null {
  if (cast !== 'KEEP') return TYPE_WORDS[CAST_TYPES[cast]]
  return copiedType === null ? null : (COPIED_WORDS.get(copiedType) ?? null)
}
