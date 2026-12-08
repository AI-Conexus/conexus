import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { inserter, registerOn } from './fake-register.ts'
import { westEuropean, withSessionSort } from './fake-sort.ts'
import type { CopyTables } from './fake-tables.ts'
import { copyTablesOn } from './fake-tables.ts'

// Invented values only (S40): a bakery, its sellers, customers and products, September and October 2026.

/** Node 24's `JSON.rawJSON` (TC39 JSON.parse source text access): raw JSON text for `JSON.stringify`, which TypeScript's lib lacks. */
const rawJSON = z
  .custom<(text: string) => unknown>((value) => typeof value === 'function')
  .parse(Reflect.get(JSON, 'rawJSON'))

/**
 * The declared type of a decimal column: text affinity keeps every digit, and the DbExplorer answers
 * it as a JSON number past a double's (Oracle's `NUMBER`).
 */
const DECIMAL = 'DECIMAL_TEXT'

export const EXACT_NOTE = {
  nunotaOffset: 99_000,
  dtneg: '2026-08-31',
  vlrnota: '1234567890123.123456',
}

type Seller = { codvend: number; apelido: string }
type Item = { codprod: number; qtdneg: number; vlrunit: number; vlrtot: number }
type Note = {
  nunota: number
  codemp: number
  dtneg: string
  codvend: number
  codparc: number
  itens: Item[]
}

/** A form of a read the double does not run, which the provider would refuse. */
class DoubleRefusal extends Error {}

/** One company's sales as Sankhya keeps them: the notes with their items, the sellers, customers and products. */
export type SalesSet = {
  codemp: number
  vendedores: readonly Seller[]
  parceiros: readonly { codparc: number; nomeparc: string }[]
  produtos: readonly { codprod: number; descrprod: string; preco: number }[]
  notas: readonly Note[]
}

const PARCEIROS = [
  { codparc: 100, nomeparc: 'MERCADO BOA VISTA' },
  { codparc: 101, nomeparc: 'LANCHONETE DO ZE' },
  { codparc: 102, nomeparc: 'CAFE DA PRACA' },
  { codparc: 103, nomeparc: 'CONSUMIDOR FINAL' },
]
const PRODUTOS = [
  { codprod: 10, descrprod: 'PAO FRANCES KG', preco: 14.9 },
  { codprod: 11, descrprod: 'BOLO DE FUBA', preco: 32 },
  { codprod: 12, descrprod: 'PAO DE QUEIJO KG', preco: 39.9 },
  { codprod: 13, descrprod: 'CAFE 250G', preco: 18.5 },
]
const DAYS = [
  ...Array.from({ length: 30 }, (_, at) => `2026-09-${String(at + 1).padStart(2, '0')}`),
  ...Array.from({ length: 31 }, (_, at) => `2026-10-${String(at + 1).padStart(2, '0')}`),
]

function cents(value: number): number {
  return Math.round(value * 100) / 100
}

/** One note a day per seller, two items each, the quantities from a fixed rule so every run is the same. */
function salesOf(codemp: number, vendedores: readonly Seller[], weight: number): SalesSet {
  const notas = DAYS.flatMap((dtneg, day) =>
    vendedores.map((seller, at) => {
      const itens = [0, 2].map((offset) => {
        const product = PRODUTOS[(day + at + offset) % PRODUTOS.length] ?? PRODUTOS[0]
        if (product === undefined) throw new Error('The double has no product.')
        const qtdneg = 1 + ((day * 7 + seller.codvend * 3 + product.codprod) % (9 + weight))
        return {
          codprod: product.codprod,
          qtdneg,
          vlrunit: product.preco,
          vlrtot: cents(qtdneg * product.preco),
        }
      })
      return {
        nunota: codemp * 100_000 + day * 10 + at,
        codemp,
        dtneg,
        codvend: seller.codvend,
        codparc: PARCEIROS[(day + at) % PARCEIROS.length]?.codparc ?? 103,
        itens,
      }
    }),
  )
  return { codemp, vendedores, parceiros: PARCEIROS, produtos: PRODUTOS, notas }
}

/** Padaria Sol's Matriz. */
export const PADARIA_SOL_MATRIZ = salesOf(
  1,
  [
    { codvend: 1, apelido: 'RITA' },
    { codvend: 2, apelido: 'JOAO' },
    { codvend: 3, apelido: 'MARCIA' },
  ],
  0,
)

/** Padaria Sol's Filial: other sellers, other totals. */
export const PADARIA_SOL_FILIAL = salesOf(
  2,
  [
    { codvend: 4, apelido: 'PEDRO' },
    { codvend: 5, apelido: 'LUCIA' },
  ],
  3,
)

/** What a seller sold in a month (`YYYY-MM`), computed from the set itself: the truth a test checks an answer against. */
export function soldBy(set: SalesSet, month: string): Map<string, number> {
  const sold = new Map<string, number>()
  for (const nota of set.notas) {
    if (!nota.dtneg.startsWith(month)) continue
    const seller = set.vendedores.find((each) => each.codvend === nota.codvend)?.apelido ?? ''
    const total = nota.itens.reduce((sum, item) => sum + item.vlrtot, 0)
    sold.set(seller, cents((sold.get(seller) ?? 0) + total))
  }
  return sold
}

/** When the registers last changed, in the double: before every note's day. */
const REGISTER_CHANGED = '2026-08-20 09:15:00'

/** When a note last changed: the evening of its day, except every tenth day of September, changed again on 20 October. */
export function changedOn(dtneg: string): string {
  return dtneg.startsWith('2026-09') && dtneg.endsWith('0')
    ? '2026-10-20 11:00:00'
    : `${dtneg} 18:30:00`
}

function tablesOf(database: DatabaseSync, set: SalesSet): void {
  database.exec(`
    CREATE TABLE TGFVEN (CODVEND INTEGER PRIMARY KEY, APELIDO TEXT, ATIVO TEXT DEFAULT 'S',
      DTALTER DATE DEFAULT '${REGISTER_CHANGED}');
    CREATE TABLE TGFPAR (CODPARC INTEGER PRIMARY KEY, NOMEPARC TEXT, RAZAOSOCIAL TEXT, CGC_CPF TEXT,
      TIPPESSOA TEXT DEFAULT 'J', ATIVO TEXT DEFAULT 'S', CLIENTE TEXT DEFAULT 'S', FORNECEDOR TEXT DEFAULT 'N',
      DTALTER DATE DEFAULT '${REGISTER_CHANGED}');
    CREATE TABLE TGFPRO (CODPROD INTEGER PRIMARY KEY, DESCRPROD TEXT, REFERENCIA TEXT, CODGRUPOPROD INTEGER,
      CODVOL TEXT DEFAULT 'UN', MARCA TEXT, ATIVO TEXT DEFAULT 'S', DTALTER DATE DEFAULT '${REGISTER_CHANGED}');
    CREATE TABLE TGFCAB (NUNOTA INTEGER PRIMARY KEY, CODEMP INTEGER, DTNEG DATE, CODVEND INTEGER,
      CODPARC INTEGER, TIPMOV TEXT, VLRNOTA ${DECIMAL}, NUMNOTA INTEGER, CODTIPOPER INTEGER DEFAULT 3200,
      STATUSNOTA TEXT DEFAULT 'L', PENDENTE TEXT DEFAULT 'S', DTALTER DATE);
    CREATE TABLE TGFITE (NUNOTA INTEGER, SEQUENCIA INTEGER, CODPROD INTEGER, QTDNEG REAL,
      VLRUNIT REAL, VLRTOT REAL, CODVOL TEXT DEFAULT 'UN');
  `)
  const insert = inserter(database)
  insert(
    'INSERT INTO TGFVEN (CODVEND, APELIDO) VALUES (?, ?)',
    set.vendedores.map((each) => [each.codvend, each.apelido]),
  )
  insert(
    'INSERT INTO TGFPAR (CODPARC, NOMEPARC, RAZAOSOCIAL) VALUES (?, ?, ?)',
    set.parceiros.map((each) => [each.codparc, each.nomeparc, each.nomeparc]),
  )
  insert(
    'INSERT INTO TGFPRO (CODPROD, DESCRPROD) VALUES (?, ?)',
    set.produtos.map((each) => [each.codprod, each.descrprod]),
  )
  insert(
    'INSERT INTO TGFCAB (NUNOTA, CODEMP, DTNEG, CODVEND, CODPARC, TIPMOV, VLRNOTA, NUMNOTA, DTALTER) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    set.notas.map((nota) => [
      nota.nunota,
      nota.codemp,
      nota.dtneg,
      nota.codvend,
      nota.codparc,
      'V',
      cents(nota.itens.reduce((sum, item) => sum + item.vlrtot, 0)),
      nota.nunota % 100_000,
      changedOn(nota.dtneg),
    ]),
  )
  const exact = set.codemp * 100_000 + EXACT_NOTE.nunotaOffset
  insert(
    'INSERT INTO TGFCAB (NUNOTA, CODEMP, DTNEG, CODVEND, CODPARC, TIPMOV, VLRNOTA, NUMNOTA, DTALTER) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      [
        exact,
        set.codemp,
        EXACT_NOTE.dtneg,
        set.vendedores[0]?.codvend ?? 0,
        PARCEIROS[0]?.codparc ?? 0,
        'V',
        EXACT_NOTE.vlrnota,
        exact % 100_000,
        changedOn(EXACT_NOTE.dtneg),
      ],
    ],
  )
  insert(
    'INSERT INTO TGFITE (NUNOTA, SEQUENCIA, CODPROD, QTDNEG, VLRUNIT, VLRTOT) VALUES (?, ?, ?, ?, ?, ?)',
    set.notas.flatMap((nota) =>
      nota.itens.map((item, at) => [
        nota.nunota,
        at + 1,
        item.codprod,
        item.qtdneg,
        item.vlrunit,
        item.vlrtot,
      ]),
    ),
  )
}

/** SQLite has no `OFFSET 0 ROWS FETCH NEXT n ROWS ONLY` (what both Oracle 12c and SQL Server take), so the double runs the same page as `LIMIT n`. */
function withLimit(sql: string): string {
  return sql.replace(/ OFFSET 0 ROWS FETCH NEXT (\d+) ROWS ONLY$/, ' LIMIT $1')
}

/** Oracle calls `SYSDATE` with no parentheses, which SQLite would read as a column. */
function withSysdate(sql: string): string {
  return sql.replace(/<= SYSDATE\b/g, '<= SYSDATE()')
}

/** The installation's hour, in the form the double keeps dates. */
const INSTALLATION = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'medium',
})

/** A `DATE` column as the DbExplorer answers it, `DDMMYYYY HH24:MI:SS` (decision 0063): the double keeps `YYYY-MM-DD[ HH:MM:SS]`. */
function asSankhyaDate(value: unknown): unknown {
  const [, year, month, day, time] =
    /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}:\d{2}:\d{2}))?$/.exec(String(value)) ?? []
  return year === undefined ? value : `${day}${month}${year} ${time ?? '00:00:00'}`
}

function literal(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')
}

/** One piece of a `LIKE` pattern as a regular expression: an escaped character, a class, `%`, `_` or itself. */
function likePart(part: string, escapeMark: unknown): string {
  if (part.length === 2 && part[0] === escapeMark) return literal(part[1] ?? '')
  if (part === '%') return '[\\s\\S]*'
  if (part === '_') return '[\\s\\S]'
  if (part.length === 1) return literal(part)
  const negated = part[1] === '^'
  const members = part.slice(negated ? 2 : 1, -1).replace(/[\\\]^[]/g, '\\$&')
  return `[${negated ? '^' : ''}${members}]`
}

/** A `LIKE` pattern as a regular expression: `%` any text, `_` one character, `[...]` or `[^...]` a class, and the escape character's next one as itself. */
function likeOf(pattern: string, escapeMark: unknown): RegExp {
  const escaped = typeof escapeMark === 'string' ? `${literal(escapeMark)}[\\s\\S]|` : ''
  const pieces = pattern.match(new RegExp(`${escaped}\\[\\^?[^\\]]+\\]|[\\s\\S]`, 'gu')) ?? []
  return new RegExp(`^${pieces.map((part) => likePart(part, escapeMark)).join('')}$`, 'u')
}

/** The answer of a read query: the columns by name and the rows in their order. */
export type QueryAnswer = { fields: string[]; rows: unknown[][] }

type Query = (sql: string) => QueryAnswer | undefined

/**
 * The set's tables in an in-memory SQLite, read by the SQL a read sends (`DbExplorerSP.executeQuery`):
 * the answer, or `undefined` when SQLite refuses the query, as Sankhya refuses one it cannot run.
 */
export function salesDatabase(set: SalesSet): Query {
  return openSales(set).query
}

/** A cell as the DbExplorer answers it: a date in Sankhya's form, a decimal as its JSON number, a BLOB as base64 (not measured on the real gateway). */
function answeredCell(cell: unknown, dated: boolean, decimal: boolean): unknown {
  if (dated && cell !== null) return asSankhyaDate(cell)
  if (cell instanceof Uint8Array) return Buffer.from(cell).toString('base64')
  return decimal && typeof cell === 'string' ? rawJSON(cell) : cell
}

/** The double's database: its query, and the copy's tables with the changes only a test route makes. */
export function openSales(
  set: SalesSet,
  now: () => number = Date.now,
): Readonly<{ query: Query; tables: CopyTables }> {
  const database = new DatabaseSync(':memory:')
  database.function('SYSDATE', () => INSTALLATION.format(now()))
  // Oracle's and SQL Server's `TRANSLATE`, which SQLite lacks: each letter of `from` becomes the one of `to` at its place.
  database.function('TRANSLATE', (text, from, to) => {
    const pairs = [...String(from)].map((letter, at) => [letter, [...String(to)][at] ?? ''])
    return [...String(text)]
      .map((letter) => pairs.find(([of]) => of === letter)?.[1] ?? letter)
      .join('')
  })
  // Oracle's `UPPER` folds every letter; SQLite's folds only ASCII.
  database.function('UPPER', { deterministic: true }, (text) =>
    text === null ? null : String(text).toUpperCase(),
  )
  // Oracle's `TO_DATE` in the two forms the reads write: the day, or the day and hour, as the double keeps dates.
  database.function('TO_DATE', { deterministic: true }, (text, format) => {
    const day = format === 'YYYY-MM-DD' && /^\d{4}-\d{2}-\d{2}$/.test(String(text))
    const hour =
      format === 'YYYY-MM-DD HH24:MI:SS' &&
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(text))
    if (!day && !hour)
      throw new DoubleRefusal('The double reads only the TO_DATE forms the kit writes.')
    return String(text)
  })
  database.function('WEST_EUROPEAN', { deterministic: true }, westEuropean)
  // Oracle answers `RAW`, not text: a blob, which SQLite never compares as equal to a text.
  database.function('NLSSORT', { deterministic: true }, (text, sort) => {
    if (sort === 'NLS_SORT=BINARY') return text === null ? null : Buffer.from(String(text))
    throw new DoubleRefusal('The double reads only the NLSSORT form the copy writes.')
  })
  // `LIKE` as SQL Server reads it, case and all: there `[...]` is a class besides `%` and `_` (#929).
  database.function('like', { deterministic: true, varargs: true }, (pattern, text, escapeMark) =>
    text === null ? null : Number(likeOf(String(pattern), escapeMark).test(String(text))),
  )
  // Oracle's `TO_CHAR` of a date in the forms the copy writes: the month, the day, or the day and hour.
  database.function('TO_CHAR', { deterministic: true }, (value, format) => {
    if (value === null) return null
    const [day = '', hour = '00:00:00'] = String(value).split(' ')
    if (format === 'YYYY-MM') return day.slice(0, 7)
    if (format === 'YYYY-MM-DD') return day
    if (format === 'YYYY-MM-DD"T"HH24:MI:SS') return `${day}T${hour}`
    throw new DoubleRefusal('The double reads only the TO_CHAR forms the kit writes.')
  })
  tablesOf(database, set)
  registerOn(database)
  const tables = copyTablesOn(database, DECIMAL)
  const query: Query = (sql) => {
    let statement: ReturnType<DatabaseSync['prepare']>
    try {
      statement = database.prepare(withSysdate(withLimit(withSessionSort(sql))))
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ERR_SQLITE_ERROR') {
        return undefined
      }
      throw error
    }
    statement.setReturnArrays(true)
    const columns = statement.columns()
    const fields = columns.map((column) => column.name)
    const dated = columns.map((column) => column.type === 'DATE')
    const decimal = columns.map((column) => column.type === DECIMAL)
    let read: ReturnType<typeof statement.all>
    try {
      read = statement.all()
    } catch (error) {
      // Sankhya refuses a query it cannot run; the double refuses the forms it does not read.
      if (error instanceof DoubleRefusal) return undefined
      throw error
    }
    return {
      fields,
      rows: read.map((row) =>
        Object.values(row).map((cell, at) =>
          answeredCell(cell, dated[at] === true, decimal[at] === true),
        ),
      ),
    }
  }
  return { query, tables }
}
