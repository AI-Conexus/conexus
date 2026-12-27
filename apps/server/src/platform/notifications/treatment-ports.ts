// The notifications' side of what they exchange with the treatment. They do not import the lake
// (the `hub-does-not-reach-lake` wall): main.ts joins the two, and the compiler checks the shapes.
import type { CompanyId, NoticedTable, PersonId, TreatmentRunId } from '@conexus/contracts'
import type { ReadTx } from '../../infra/database/database.ts'

/** A model that held or came back, for the people who may approve treatments to be told. */
export type TreatmentNews = Readonly<{
  companyId: CompanyId
  runId: TreatmentRunId
  /** The model's name, `silver__<table>` or `gold__<table>`, which the table's check keeps well formed. */
  name: string
  kind: 'HELD' | 'BACK'
  recipients: readonly PersonId[]
  at: Date
}>

/** The tables a notice names that still exist, by model name; one that left is absent. */
export type NoticedTables = (
  tx: ReadTx,
  companyId: CompanyId,
  names: readonly string[],
) => Promise<ReadonlyMap<string, NoticedTable>>
