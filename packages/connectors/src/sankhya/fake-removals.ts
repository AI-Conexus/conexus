// The double's lists of what left the notes and the finance, and how a note gets into them.
import type { DatabaseSync } from 'node:sqlite'
import { inserter } from './fake-register.ts'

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
export function removalLists(database: DatabaseSync): void {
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
export function listNote(database: DatabaseSync, nunota: number, at: string): boolean {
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
export function removeNote(database: DatabaseSync, nunota: number, at: string): boolean {
  const listed = listNote(database, nunota, at)
  for (const table of ['TGFNFE', 'TGFITE', 'TGFCAB'])
    database.prepare(`DELETE FROM ${table} WHERE NUNOTA = ?`).run(nunota)
  return listed
}
