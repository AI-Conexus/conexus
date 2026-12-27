import type { Email } from '@conexus/contracts'
import type { MailMessage } from '../../infra/mail/mail.ts'
import type { TreatmentMailProps } from './notification-render.mjs'
import { renderTreatment } from './notification-render.mjs'

const TREATMENT_SUBJECTS = {
  TREATMENT_HELD: 'travou',
  TREATMENT_BACK: 'voltou',
} as const satisfies Record<TreatmentMailProps['kind'], string>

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
