import type { SQLInputValue, SQLOutputValue } from 'node:sqlite'

/** A page that sorts a bare column sorts it as a Brazilian Oracle session does; a comparison stays by bytes. */
export function withSessionSort(sql: string): string {
  return sql.replace(
    / ORDER BY (.+)(?= OFFSET 0 ROWS)/,
    (_, terms: string) =>
      ` ORDER BY ${terms.replace(/(?<=^|, )T\.\w+(?=$|, )/g, 'WEST_EUROPEAN($&)')}`,
  )
}

/** Oracle's `NLS_SORT = WEST_EUROPEAN` near enough: letters before digits, then the case; a blank and a mark weigh last. */
export function westEuropean(value: SQLOutputValue): SQLInputValue {
  if (typeof value !== 'string') return value
  const letters = value.normalize('NFD').replace(/[^A-Za-z0-9]/g, '')
  return `${letters.toUpperCase().replace(/\d/g, (digit) => `~${digit}`)} ${value}`
}
