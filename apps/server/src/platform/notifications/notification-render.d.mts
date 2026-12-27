import type { NotificationRow } from '@conexus/contracts'

export type TreatmentMailProps = {
  /** The label of a Tratado table, the name of a Negócio one. */
  table: string
  kind: Extract<NotificationRow, { table: unknown }>['kind']
  /** The hour of the run, HH:MM. */
  at: string
  link: string
  to: string
}

export function renderTreatment(props: TreatmentMailProps): Promise<{ html: string; text: string }>
