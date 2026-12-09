import type { NotificationRow } from '@conexus/hub-api'

export type AutomationMailProps = {
  name: string
  /** How the automation's run ended: the kind of the notification it comes with. */
  kind: Extract<NotificationRow, { automation: unknown }>['kind']
  link: string
  to: string
}

export type TreatmentMailProps = {
  /** The label of a Tratado table, the name of a Negócio one. */
  table: string
  kind: Extract<NotificationRow, { table: unknown }>['kind']
  /** The hour of the run, HH:MM. */
  at: string
  link: string
  to: string
}

export function renderAutomation(
  props: AutomationMailProps,
): Promise<{ html: string; text: string }>

export function renderTreatment(props: TreatmentMailProps): Promise<{ html: string; text: string }>
