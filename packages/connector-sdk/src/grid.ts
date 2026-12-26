// What any spreadsheet gives, whatever the system: a header row of texts, and cells that say their
// type. Google Sheets, Excel and a CSV file become columns and values here, and only here.
import { SourceColumn } from './tables.ts'
import { slugOf } from './tables-names.ts'

export type GridCell =
  | Readonly<{ type: 'text'; value: string }>
  | Readonly<{ type: 'number'; value: number }>
  | Readonly<{ type: 'boolean'; value: boolean }>
  // The spreadsheet's serial number: days since 1899-12-30, and the day's fraction as the time.
  | Readonly<{ type: 'date' | 'timestamp' | 'time'; value: number }>
  | null

const COLUMN_MAX = 60
const LETTERS = 26

/** `0` is `a`, `26` is `aa`: the column as the spreadsheet calls it. */
function letterOf(at: number): string {
  const head = at < LETTERS ? '' : letterOf(Math.floor(at / LETTERS) - 1)
  return `${head}${String.fromCharCode('a'.charCodeAt(0) + (at % LETTERS))}`
}

function ending(name: string, suffix: string): string {
  return `${name.slice(0, COLUMN_MAX - suffix.length)}${suffix}`
}

/** A header as a column name: a leading digit gets `c_`, and a header with no letter nor digit is named by its column. */
function nameOf(header: string, at: number): string {
  const slug = slugOf(header)
  if (slug === '') return `c_${letterOf(at)}1`
  return ending(/^[0-9]/.test(slug) ? `c_${slug}` : slug, '')
}

/**
 * The column names a header row gives, left to right, until its first empty cell (Airbyte's
 * `parse_raw_schema_values`). A name that repeats, or is `taken`, gets its cell (`nome_c1`); no two
 * are alike, whatever the header says.
 */
export function columnNamesOf(header: readonly string[], taken: readonly string[] = []): string[] {
  const end = header.findIndex((cell) => cell.trim() === '')
  const plain = header.slice(0, end === -1 ? header.length : end).map(nameOf)
  const used = new Set(taken)
  return plain.map((name, at) => {
    const repeated = taken.includes(name) || plain.indexOf(name) !== plain.lastIndexOf(name)
    let column = repeated ? ending(name, `_${letterOf(at)}1`) : name
    // A cell's name can meet a header that already says it.
    for (let count = 2; used.has(column); count++)
      column = ending(name, `_${letterOf(at)}1_${count}`)
    used.add(column)
    return SourceColumn.parse(column)
  })
}

/** How many titled columns `columnNamesOf` leaves out, after the header's first empty cell. */
export function columnsAfterGap(header: readonly string[]): number {
  const end = header.findIndex((cell) => cell.trim() === '')
  return end === -1 ? 0 : header.slice(end + 1).filter((cell) => cell.trim() !== '').length
}

const SERIAL_ZERO = Date.UTC(1899, 11, 30)
const DAY_SECONDS = 86_400
const YEAR = /^\d{4}-/

/** The serial as `2026-12-10T14:30:00`, to the nearest second; null outside the years a date column holds. */
function momentOf(serial: number): string | null {
  const moment = new Date(SERIAL_ZERO + Math.round(serial * DAY_SECONDS) * 1000)
  if (Number.isNaN(moment.getTime())) return null
  const written = moment.toISOString()
  return YEAR.test(written) ? written.slice(0, 19) : null
}

/**
 * A cell as the text the lake keeps, the same for every company: `12.5`, `2026-12-10`,
 * `2026-12-10T14:30:00`, `14:30:00`, `true`; an empty one is null. A time of a day or more is a
 * length of time and stays the number. A number formatted as a date that is no date
 * stays the number, so one odd cell never stops a copy.
 */
export function textOfCell(cell: GridCell): string | null {
  if (cell === null) return null
  if (cell.type === 'text') return cell.value === '' ? null : cell.value
  if (cell.type === 'number' || cell.type === 'boolean') return String(cell.value)
  if (cell.type === 'time')
    return cell.value >= 0 && cell.value < 1
      ? (momentOf(cell.value)?.slice(11) ?? String(cell.value))
      : String(cell.value)
  // A date is the day the cell is on, so its hour never rounds it into the next one.
  const moment = momentOf(cell.type === 'date' ? Math.floor(cell.value) : cell.value)
  if (moment === null) return String(cell.value)
  return cell.type === 'date' ? moment.slice(0, 10) : moment
}
