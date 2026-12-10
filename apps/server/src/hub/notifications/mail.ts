import type { Email } from '@conexus/hub-api'
import type { MailMessage } from '../../platform/mail.ts'
import type { AutomationMailProps, TreatmentMailProps } from './notification-render.mjs'
import { renderAutomation, renderTreatment } from './notification-render.mjs'

const SUBJECTS = {
  AUTOMATION_DONE: 'pronta',
  AUTOMATION_FAILED: 'falhou',
  AUTOMATION_PAUSED: 'pausada',
} as const satisfies Record<AutomationMailProps['kind'], string>

const TREATMENT_SUBJECTS = {
  TREATMENT_HELD: 'travou',
  TREATMENT_BACK: 'voltou',
} as const satisfies Record<TreatmentMailProps['kind'], string>

/**
 * The e-mail that tells the owner an automation's run ended: the automation's name and the address
 * to open, and nothing of the answer or the company's figures (founder G1).
 */
export async function automationMail(
  input: AutomationMailProps & { to: Email },
): Promise<MailMessage> {
  return {
    to: input.to,
    subject: `Automação ${input.name}: ${SUBJECTS[input.kind]}`,
    ...(await renderAutomation(input)),
  }
}

/** The e-mail that tells who approves treatments that a table held or came back: its name, the hour and the address, and nothing of the data. */
export async function treatmentMail(
  input: TreatmentMailProps & { to: Email },
): Promise<MailMessage> {
  return {
    to: input.to,
    subject: `Conexus: ${input.table} ${TREATMENT_SUBJECTS[input.kind]}`,
    ...(await renderTreatment(input)),
  }
}
