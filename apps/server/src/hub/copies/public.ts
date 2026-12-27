export type { LakeClock } from './lake-clock.ts'
export type { CompanyScope, TreatmentHooks } from './lake-close.ts'
export { companyScope, lakeOf } from './lake-close.ts'
export { discoveryOf } from './lake-discover.ts'
export { awsDown } from './lake-drop.ts'
export { COPY_TIMEZONE } from './lake-due.ts'
export { lakeFolderExists } from './lake-folders.ts'

import { copiedColumns } from './lake-marked.ts'
import { heldAccount, noteAccount } from './lake-restart.ts'

export {
  copiedColumns,
  copiedTablesOf,
  heldSilverNames,
  markedColumnsOf,
  markedRowsOf,
  markedTablesOf,
  renameSilverTable,
} from './lake-marked.ts'
export type { LakeRuns } from './lake-run.ts'
export { requestTaskStop } from './lake-stop.ts'
export {
  COPY_TASK_SCHEMA,
  CopyTaskResult,
  CopyTaskSpec,
  copyTaskSchema,
  PARAMETER_MAX_BYTES,
  specText,
} from './lake-task.ts'
export { restartedSilverSince } from './lake-restart.ts'
export { lakeCopiesOf } from './lake-wiring.ts'

/** What the connectors ask of the copies, given at the Hub's start (subjects do not import each other). */
export const copyPorts = { copiedColumns, accounts: { held: heldAccount, note: noteAccount } }
