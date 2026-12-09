import type { DatabaseSync } from 'node:sqlite'
import { deriveOn, linksOn } from './fake-links.ts'
import { EMPRESAS, inserter } from './fake-register.ts'

const OWNER = 'CONEXUS'

/** TGFCAB as P3 measured it: 449 columns besides a CLOB, some of them the company's own (`AD_`). */
export const WIDE_COLUMNS = 450
const CUSTOM_COLUMNS = 10

/** The XML of one note past a whole page of bytes (PS2: one note reached 356,901 characters). */
export const LARGE_XML_BYTES = 1_048_576 + 4_096

/** A column whose dictionary type the kit's map does not know. */
export const UNKNOWN_TYPE_COLUMN = 'CAMPO425'

/** A physical column the installation's dictionary does not list, as a real TSIEMP has DHALTER (L.2). */
export const OUTSIDE_DICTIONARY = { table: 'TSIEMP', column: 'DHALTER' } as const

/** The months the window table has rows in, two of them out of the calendar (A0D). */
export const WINDOW_MONTHS = ['0208-12', '2026-08', '2026-09', '2026-10', '2026-11', '2109-07']

/** Who the delete triggers record, which the copy leaves out. Invented. */
const DELETED_BY = ['operador', 'estacao-1', 'portal', 7] as const

/** Notes already gone before any read: the same item key deleted twice, as `TRG_DLT_TGFITE` allows. */
const LONG_GONE = {
  notas: [[900_001, 'V', '2026-10-02 09:00:00', '2026-10-01 08:00:00']],
  itens: [
    [900_001, 1, '2026-10-02 09:00:00'],
    [900_001, 1, '2026-10-03 11:30:00'],
    [900_001, 2, '2026-10-03 11:30:00'],
  ],
  titulos: [[800_001, '2026-10-02 09:00:00']],
} as const

/** The four lists of what left the notes and the finance, with the columns the triggers' inserts name. */
function removalLists(database: DatabaseSync): void {
  database.exec(`
    CREATE TABLE TGFCAN (NUMNOTA INTEGER, CODEMP INTEGER, SERIENOTA TEXT, DTNEG DATE, NUNOTA INTEGER,
      DTCANC DATE, MOTCANCEL TEXT, CODMAQ INTEGER, PRIMARY KEY (NUMNOTA, CODEMP, SERIENOTA, DTNEG, CODMAQ));
    CREATE TABLE TGFCAB_EXC (NUNOTA INTEGER, TIPMOV TEXT, DHEXCLUSAO DATE, DTALTER DATE,
      NT_USERNAME TEXT, HOSTNAME TEXT, PROGRAMA TEXT, CODUSU INTEGER, PRIMARY KEY (NUNOTA, DHEXCLUSAO));
    CREATE TABLE TGFITE_EXC (NUNOTA INTEGER, SEQUENCIA INTEGER, DHEXCLUSAO DATE, NT_USERNAME TEXT,
      HOSTNAME TEXT, PROGRAMA TEXT, CODUSU INTEGER, USUARIO TEXT,
      PRIMARY KEY (NUNOTA, SEQUENCIA, DHEXCLUSAO));
    CREATE TABLE TGFFIN_EXC (NUFIN INTEGER, DHEXCLUSAO DATE, NT_USERNAME TEXT, HOSTNAME TEXT,
      PROGRAMA TEXT, CODUSU INTEGER, PRIMARY KEY (NUFIN, DHEXCLUSAO));
  `)
  const insert = inserter(database)
  // The same number, company, series and day on two printers: only CODMAQ tells them apart.
  insert('INSERT INTO TGFCAN VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    [1, 1, ' ', '2026-10-01', 900_001, '2026-10-02', 'Pedido repetido pelo cliente', 0],
    [1, 1, ' ', '2026-10-01', null, '2026-10-02', 'Cupom refeito', 2],
  ])
  insert(
    'INSERT INTO TGFCAB_EXC VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    LONG_GONE.notas.map((row) => [...row, ...DELETED_BY]),
  )
  insert(
    'INSERT INTO TGFITE_EXC VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    LONG_GONE.itens.map((row) => [...row, ...DELETED_BY, 'OPERADOR']),
  )
  insert(
    'INSERT INTO TGFFIN_EXC VALUES (?, ?, ?, ?, ?, ?)',
    LONG_GONE.titulos.map((row) => [...row, ...DELETED_BY]),
  )
}

/** A note's header and items written to the deletion lists, as when its key left once; the rows stay. */
function listNote(database: DatabaseSync, nunota: number, at: string): boolean {
  const kept = database
    .prepare(
      'INSERT INTO TGFCAB_EXC SELECT NUNOTA, TIPMOV, ?, DTALTER, ?, ?, ?, ? FROM TGFCAB WHERE NUNOTA = ?',
    )
    .run(at, ...DELETED_BY, nunota)
  database
    .prepare(
      'INSERT INTO TGFITE_EXC SELECT NUNOTA, SEQUENCIA, ?, ?, ?, ?, ?, ? FROM TGFITE WHERE NUNOTA = ?',
    )
    .run(at, ...DELETED_BY, 'OPERADOR', nunota)
  return kept.changes > 0
}

/** A confirmed note leaving as Sankhya's delete triggers record it: to the lists, then gone. */
function removeNote(database: DatabaseSync, nunota: number, at: string): boolean {
  const listed = listNote(database, nunota, at)
  for (const table of ['TGFNFE', 'TGFITE', 'TGFCAB'])
    database.prepare(`DELETE FROM ${table} WHERE NUNOTA = ?`).run(nunota)
  return listed
}

/** What the test routes change between two reads: a note, a price, a NF-e's events, a new column, a table with no row. */
export type CopyTables = Readonly<{
  /**
   * `APAGAR` leaves no trace, as a note never confirmed; `EXCLUIR` writes the deletion lists and
   * removes; `LISTAR` writes them and removes nothing, as a live row whose key is listed.
   */
  note(
    nunota: number,
    action: 'ALTERAR' | 'CRIAR' | 'APAGAR' | 'EXCLUIR' | 'LISTAR',
    at?: string,
  ): boolean
  /** A product's price in table 1, written or removed with no change date, as `TGFEXC` mostly has it. */
  price(codprod: number, action: 'ALTERAR' | 'CRIAR' | 'APAGAR', value?: string): boolean
  nfe(nunota: number): boolean
  addColumn(): string
  /** Invoices an order, or returns a note, as Sankhya's triggers leave it; false when it cannot. */
  derive: ReturnType<typeof deriveOn>
  /** A table that answers no row until `refill`; false when the copy has no such table. */
  empty(table: string): boolean
  refill(table: string): boolean
}>

/** A column Oracle declares with a scale, as the real `TGFCAB.VLRDESCPARCERIA` is `NUMBER(18,4)`; every other number declares none. */
export const DECLARED_DECIMAL = {
  table: 'TGFEFDVMRSTDIA',
  column: 'VLRMEDIA',
  precision: 18,
  scale: 4,
} as const

/** A calculated number in the first note of `TGFCAB`, with ten places and no declared scale, as the real table carries (issue 1380). */
const CALCULATED = { column: 'CAMPO003', value: '2.1234567895' } as const

const CHANGED_BY_TEST = '2026-11-20 10:00:00'

const DESCRIPTIONS: Readonly<Record<string, string>> = {
  TGFCAB: 'Cabeçalho da Nota',
  TGFITE: 'Itens da Nota',
  TGFPAR: 'Parceiros',
  TGFPRO: 'Produtos',
  TGFVEN: 'Vendedores',
  TGFEFDVMRSTDIA: 'EFD Valor Médio ICMS ST Diário',
  TGFNFE: 'Arquivos XML de NFe',
  TSIEMP: 'Empresas',
  TGFVOL: 'Unidades',
  TGFCUS: 'Custos',
  TGFEXC: 'Preços',
  TGFCAN: 'Notas Canceladas',
  TGFCAB_EXC: 'Cabeçalhos Excluídos',
  TGFITE_EXC: 'Itens Excluídos',
  TGFFIN_EXC: 'Financeiro Excluído',
}

/** Units as a real installation names them: one text, upper and lower case, letters and digits. */
const UNITS = 'Bd CJ CT CX Cx DZ FD GL KG LT M2 M3 MT PC PR Pc RL SC TB UN Un VD kg m2 un'.split(
  ' ',
)

const DAY_COLUMNS = new Set(['DTNEG', 'DTREF', 'DTMOV', 'DTATUAL', 'DTCANC'])

/** TDDCAM.TIPCAMPO from the double's declared type: a day or a day with the hour, a number, a CLOB, a BLOB, a text. */
function tipcampo(name: string, declared: string): string {
  if (name === UNKNOWN_TYPE_COLUMN) return 'X'
  if (declared === 'INTEGER') return 'I'
  if (declared === 'REAL' || declared === 'DECIMAL_TEXT') return 'F'
  if (declared === 'DATE') return DAY_COLUMNS.has(name) ? 'D' : 'H'
  if (declared === 'CLOB') return 'C'
  if (declared === 'BLOB') return 'B'
  return 'S'
}

function wideColumns(decimal: string): readonly (readonly [string, string, string])[] {
  const types = ['TEXT', 'INTEGER', decimal, 'DATE'] as const
  const plain = Array.from({ length: WIDE_COLUMNS - 12 - CUSTOM_COLUMNS }, (_, at) => {
    const name = `CAMPO${String(at + 1).padStart(3, '0')}`
    const type = types[at % types.length] ?? 'TEXT'
    const value =
      type === 'TEXT'
        ? `'texto ' || NUNOTA`
        : type === 'INTEGER'
          ? `NUNOTA % ${at + 2}`
          : type === 'DATE'
            ? 'DTALTER'
            : `'${at}.25'`
    return [name, type, value] as const
  })
  const custom = Array.from({ length: CUSTOM_COLUMNS }, (_, at) => {
    const name = `AD_CAMPO${String(at + 1).padStart(2, '0')}`
    return [name, 'TEXT', `'da empresa ' || NUNOTA`] as const
  })
  return [...plain, ...custom]
}

function windowRows(): (string | number)[][] {
  return WINDOW_MONTHS.flatMap((month, at) =>
    [1, 2].map((codprod) => [
      1,
      `${month}-01`,
      codprod,
      'ST',
      'D',
      `${month}-15`,
      `${at}.${codprod}0`,
    ]),
  )
}

/** Four costs of each product in one day: the dictionary says DTATUAL is a day, and it keeps the hour. */
function costRows(): (string | number)[][] {
  return Array.from({ length: 40 }, (_, at) => {
    const hour = at % 4
    const when = `2026-11-10 ${String(8 + hour).padStart(2, '0')}:00:00`
    return [1 + Math.floor(at / 4), 1, when, 4 - hour, ' ', 100 + hour, 1, when]
  })
}

function xmlOf(nunota: number, bytes: number): string {
  const head = `<nfeProc><NFe><infNFe Id="NFe${nunota}">`
  const tail = '</infNFe></NFe></nfeProc>'
  return `${head}${'x'.repeat(Math.max(0, bytes - head.length - tail.length))}${tail}`
}

function create(database: DatabaseSync, decimal: string): void {
  const wide = wideColumns(decimal)
  for (const [name, type] of wide) database.exec(`ALTER TABLE TGFCAB ADD COLUMN ${name} ${type}`)
  database.exec(
    `UPDATE TGFCAB SET ${wide.map(([name, , value]) => `${name} = ${value}`).join(', ')}`,
  )
  database.exec(
    `UPDATE TGFCAB SET ${CALCULATED.column} = '${CALCULATED.value}' WHERE NUNOTA = (SELECT MIN(NUNOTA) FROM TGFCAB)`,
  )
  database.exec(`
    ALTER TABLE TGFITE ADD COLUMN DTALTER DATE;
    UPDATE TGFITE SET DTALTER = (SELECT DTALTER FROM TGFCAB WHERE TGFCAB.NUNOTA = TGFITE.NUNOTA);
    UPDATE TGFITE SET DTALTER = NULL
      WHERE NUNOTA = (SELECT MIN(NUNOTA) FROM TGFITE) AND SEQUENCIA = 1;
    ALTER TABLE TGFPRO ADD COLUMN IMAGEM BLOB;
    CREATE TABLE TGFEFDVMRSTDIA (CODEMP INTEGER, DTREF DATE, CODPROD INTEGER, TIPIMPOSTO TEXT,
      TIPMEDIA TEXT, DTMOV DATE, VLRMEDIA ${decimal},
      PRIMARY KEY (CODEMP, DTREF, CODPROD, TIPIMPOSTO, TIPMEDIA, DTMOV));
    CREATE TABLE TGFNFE (NUNOTA INTEGER PRIMARY KEY, CHAVENFE TEXT, XML CLOB, XMLCANC CLOB);
    CREATE TABLE TSIEMP (CODEMP INTEGER PRIMARY KEY, NOMEFANTASIA TEXT, RAZAOSOCIAL TEXT,
      DHALTER DATE, LOGOMARCA BLOB);
    CREATE TABLE TGFVOL (CODVOL TEXT PRIMARY KEY, DESCRVOL TEXT);
    CREATE TABLE TGFCUS (CODPROD INTEGER, CODEMP INTEGER, DTATUAL DATE, CODLOCAL INTEGER,
      CONTROLE TEXT, NUNOTA INTEGER, SEQUENCIA INTEGER, DHALTER DATE,
      PRIMARY KEY (CODPROD, CODEMP, DTATUAL, CODLOCAL, CONTROLE, NUNOTA, SEQUENCIA));
    CREATE TABLE TGFEXC (NUTAB INTEGER, CODPROD INTEGER, CODLOCAL INTEGER, CONTROLE TEXT,
      VLRVENDA ${decimal}, DHALTREG DATE, PRIMARY KEY (NUTAB, CODPROD, CODLOCAL, CONTROLE));
    INSERT INTO TGFEXC VALUES (1, 10, 0, ' ', '12.50', NULL), (1, 11, 0, ' ', '8.00', NULL),
      (1, 12, 0, ' ', '30.00', '2026-11-10 08:00:00');
  `)
  removalLists(database)
  database
    .prepare('UPDATE TGFPRO SET IMAGEM = ? WHERE CODPROD = 10')
    .run(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0, 255))
  const insert = inserter(database)
  insert(
    'INSERT INTO TSIEMP (CODEMP, NOMEFANTASIA, RAZAOSOCIAL, DHALTER) VALUES (?, ?, ?, ?)',
    EMPRESAS.map((empresa, at) => [
      empresa.codigoEmpresa,
      empresa.nomeFantasia,
      empresa.razaoSocial,
      `2026-11-1${at} 08:30:00`,
    ]),
  )
  insert('INSERT INTO TGFEFDVMRSTDIA VALUES (?, ?, ?, ?, ?, ?, ?)', windowRows())
  insert(
    'INSERT INTO TGFVOL VALUES (?, ?)',
    UNITS.map((unit) => [unit, `Unidade ${unit}`]),
  )
  insert('INSERT INTO TGFCUS VALUES (?, ?, ?, ?, ?, ?, ?, ?)', costRows())
  const notes = database.prepare('SELECT NUNOTA FROM TGFCAB ORDER BY NUNOTA LIMIT 3').all()
  insert(
    'INSERT INTO TGFNFE (NUNOTA, CHAVENFE, XML) VALUES (?, ?, ?)',
    notes.map(({ NUNOTA }, at) => [
      Number(NUNOTA),
      `3526${String(NUNOTA).padStart(40, '0')}`,
      xmlOf(Number(NUNOTA), at === 1 ? LARGE_XML_BYTES : 2_000),
    ]),
  )
}

/** The dictionary of the tables above: TDDTAB, TDDCAM (with a calculated field the join leaves out) and Oracle's ALL_TAB_COLUMNS. */
function dictionary(database: DatabaseSync): (table: string) => void {
  database.function('SYS_CONTEXT', (_namespace, _parameter) => OWNER)
  database.exec(`
    CREATE TABLE TDDTAB (NOMETAB TEXT PRIMARY KEY, DESCRTAB TEXT, ADICIONAL TEXT);
    CREATE TABLE TDDCAM (NUCAMPO INTEGER PRIMARY KEY, NOMETAB TEXT, NOMECAMPO TEXT, DESCRCAMPO TEXT,
      TIPCAMPO TEXT, CALCULADO TEXT, ADICIONAL TEXT);
    CREATE TABLE DECLARED_DECIMAL (table_name TEXT, column_name TEXT, precision INTEGER, scale INTEGER);
    CREATE VIEW ALL_TAB_COLUMNS AS
      SELECT '${OWNER}' AS OWNER, m.name AS TABLE_NAME, p.name AS COLUMN_NAME, p.cid + 1 AS COLUMN_ID,
        CASE p.type WHEN 'INTEGER' THEN 'NUMBER' WHEN 'REAL' THEN 'NUMBER' WHEN 'DECIMAL_TEXT' THEN 'NUMBER'
          WHEN 'DATE' THEN 'DATE' WHEN 'CLOB' THEN 'CLOB' WHEN 'BLOB' THEN 'BLOB' ELSE 'VARCHAR2' END AS DATA_TYPE,
        d.precision AS DATA_PRECISION, d.scale AS DATA_SCALE
      FROM sqlite_master m JOIN pragma_table_info(m.name) p
        LEFT JOIN DECLARED_DECIMAL d ON d.table_name = m.name AND d.column_name = p.name
      WHERE m.type = 'table';
  `)
  database
    .prepare('INSERT INTO DECLARED_DECIMAL VALUES (?, ?, ?, ?)')
    .run(
      DECLARED_DECIMAL.table,
      DECLARED_DECIMAL.column,
      DECLARED_DECIMAL.precision,
      DECLARED_DECIMAL.scale,
    )
  const field = database.prepare(
    'INSERT INTO TDDCAM (NOMETAB, NOMECAMPO, DESCRCAMPO, TIPCAMPO, CALCULADO, ADICIONAL) VALUES (?, ?, ?, ?, ?, ?)',
  )
  return (table) => {
    const columns = database
      .prepare(`SELECT name, type FROM pragma_table_info('${table}')`)
      .all()
      .map(({ name, type }) => [String(name), String(type)] as const)
    for (const [name, type] of columns) {
      const known = database
        .prepare('SELECT 1 FROM TDDCAM WHERE NOMETAB = ? AND NOMECAMPO = ?')
        .get(table, name)
      const outside = table === OUTSIDE_DICTIONARY.table && name === OUTSIDE_DICTIONARY.column
      if (known !== undefined || outside) continue
      const custom = name.startsWith('AD_') ? 'S' : 'N'
      field.run(table, name, `Campo ${name.toLowerCase()}`, tipcampo(name, type), 'N', custom)
    }
  }
}

function pricesOn(database: DatabaseSync): CopyTables['price'] {
  return (codprod, action, value = '1.00') => {
    const done =
      action === 'APAGAR'
        ? database.prepare('DELETE FROM TGFEXC WHERE CODPROD = ?').run(codprod)
        : action === 'ALTERAR'
          ? database.prepare('UPDATE TGFEXC SET VLRVENDA = ? WHERE CODPROD = ?').run(value, codprod)
          : database
              .prepare("INSERT OR IGNORE INTO TGFEXC VALUES (1, ?, 0, ' ', ?, NULL)")
              .run(codprod, value)
    return done.changes > 0
  }
}

/** The copy's tables on the double's database, described in its dictionary, and the changes the test routes make. */
export function copyTablesOn(database: DatabaseSync, decimal: string): CopyTables {
  create(database, decimal)
  linksOn(database)
  const describe = dictionary(database)
  for (const [table, description] of Object.entries(DESCRIPTIONS)) {
    database.prepare('INSERT INTO TDDTAB VALUES (?, ?, ?)').run(table, description, 'N')
    describe(table)
  }
  database
    .prepare(
      "INSERT INTO TDDCAM (NOMETAB, NOMECAMPO, DESCRCAMPO, TIPCAMPO, CALCULADO, ADICIONAL) VALUES ('TGFCAB', 'VLRLIQCALC', 'Valor líquido', 'F', 'S', 'N')",
    )
    .run()
  let added = 0
  const emptied = new Set<string>()
  return {
    note(nunota, action, at = CHANGED_BY_TEST) {
      if (action === 'EXCLUIR') return removeNote(database, nunota, at)
      if (action === 'LISTAR') return listNote(database, nunota, at)
      if (action === 'APAGAR') database.prepare('DELETE FROM TGFNFE WHERE NUNOTA = ?').run(nunota)
      const done =
        action === 'APAGAR'
          ? database.prepare('DELETE FROM TGFCAB WHERE NUNOTA = ?').run(nunota)
          : action === 'ALTERAR'
            ? database
                .prepare("UPDATE TGFCAB SET VLRNOTA = '1.00', DTALTER = ? WHERE NUNOTA = ?")
                .run(at, nunota)
            : database
                .prepare(
                  "INSERT OR IGNORE INTO TGFCAB (NUNOTA, CODEMP, DTNEG, CODVEND, CODPARC, TIPMOV, VLRNOTA, NUMNOTA, DTALTER) VALUES (?, 1, '2026-11-20', 1, 100, 'V', '10.00', ?, ?)",
                )
                .run(nunota, nunota % 100_000, at)
      return done.changes > 0
    },
    price: pricesOn(database),
    derive: deriveOn(database),
    nfe(nunota) {
      const done = database
        .prepare('UPDATE TGFNFE SET XMLCANC = ? WHERE NUNOTA = ?')
        .run(`<procEventoNFe><evento>cancelamento ${nunota}</evento></procEventoNFe>`, nunota)
      return done.changes > 0
    },
    addColumn() {
      added += 1
      const name = `AD_NOVA${String(added).padStart(2, '0')}`
      database.exec(`ALTER TABLE TGFCAB ADD COLUMN ${name} TEXT`)
      describe('TGFCAB')
      return name
    },
    empty(table) {
      if (!Object.hasOwn(DESCRIPTIONS, table) || emptied.has(table)) return false
      database.exec(
        `CREATE TABLE GUARDADA_${table} AS SELECT * FROM ${table}; DELETE FROM ${table}`,
      )
      emptied.add(table)
      return true
    },
    refill(table) {
      if (!emptied.delete(table)) return false
      database.exec(
        `INSERT INTO ${table} SELECT * FROM GUARDADA_${table}; DROP TABLE GUARDADA_${table}`,
      )
      return true
    },
  }
}
