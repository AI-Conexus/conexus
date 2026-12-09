// The double's links between notes, with what Sankhya's triggers write on the origin (TRG_INC_TGFVAR).
import type { DatabaseSync } from 'node:sqlite'

/** The note a test derives from another: its number, when, and how much of each item it takes; all that is left when not said. */
export type Derived = Readonly<{ nunota: number; at: string; quantity?: number }>

export function linksOn(database: DatabaseSync): void {
  database.exec(`
    ALTER TABLE TGFITE ADD COLUMN PENDENTE TEXT DEFAULT 'S';
    ALTER TABLE TGFITE ADD COLUMN QTDENTREGUE REAL DEFAULT 0;
    CREATE TABLE TGFVAR (NUNOTA INTEGER, SEQUENCIA INTEGER, NUNOTAORIG INTEGER, SEQUENCIAORIG INTEGER,
      QTDATENDIDA REAL, PRIMARY KEY (NUNOTA, SEQUENCIA, NUNOTAORIG, SEQUENCIAORIG));
    -- A note linked to itself, which delivers no other note.
    INSERT INTO TGFVAR SELECT MAX(NUNOTA), 1, MAX(NUNOTA), 1, 0 FROM TGFCAB;
  `)
}

/**
 * An invoice of an order, or a return of an invoice: a new note linked to the origin, whose items
 * take the delivered quantity and the open mark with no change date of their own.
 */
export function deriveOn(database: DatabaseSync) {
  return (origin: number, { nunota, at, quantity }: Derived): boolean => {
    const made = database
      .prepare(
        `INSERT INTO TGFCAB (NUNOTA, CODEMP, DTNEG, CODVEND, CODPARC, TIPMOV, VLRNOTA, NUMNOTA, DTALTER)
         SELECT ?, CODEMP, ?, CODVEND, CODPARC, TIPMOV, VLRNOTA, ?, ? FROM TGFCAB WHERE NUNOTA = ?`,
      )
      .run(nunota, at.slice(0, 10), nunota % 100_000, at, origin)
    if (made.changes === 0) return false
    const taken = 'MIN(COALESCE(?, QTDNEG - QTDENTREGUE), QTDNEG - QTDENTREGUE)'
    database
      .prepare(
        `INSERT INTO TGFITE (NUNOTA, SEQUENCIA, CODPROD, QTDNEG, VLRUNIT, VLRTOT, DTALTER)
         SELECT ?, SEQUENCIA, CODPROD, ${taken}, VLRUNIT, VLRTOT, ? FROM TGFITE WHERE NUNOTA = ?`,
      )
      .run(nunota, quantity ?? null, at, origin)
    database
      .prepare(
        'INSERT INTO TGFVAR SELECT NUNOTA, SEQUENCIA, ?, SEQUENCIA, QTDNEG FROM TGFITE WHERE NUNOTA = ?',
      )
      .run(origin, nunota)
    database
      .prepare(
        `UPDATE TGFITE SET QTDENTREGUE = QTDENTREGUE + (SELECT QTDATENDIDA FROM TGFVAR V
           WHERE V.NUNOTA = ? AND V.NUNOTAORIG = TGFITE.NUNOTA AND V.SEQUENCIAORIG = TGFITE.SEQUENCIA)
         WHERE NUNOTA = ?`,
      )
      .run(nunota, origin)
    database
      .prepare(
        "UPDATE TGFITE SET PENDENTE = CASE WHEN QTDNEG <= QTDENTREGUE THEN 'N' ELSE 'S' END WHERE NUNOTA = ?",
      )
      .run(origin)
    database
      .prepare(
        `UPDATE TGFCAB SET PENDENTE = CASE WHEN EXISTS (SELECT 1 FROM TGFITE WHERE NUNOTA = ? AND PENDENTE = 'S')
           THEN 'S' ELSE 'N' END WHERE NUNOTA = ?`,
      )
      .run(origin, origin)
    return true
  }
}
