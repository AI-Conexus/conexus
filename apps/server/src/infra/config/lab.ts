import { CompanyId, PersonId } from '@conexus/contracts'
import { z } from 'zod'

/** Whose data and account a Lab comparison uses; no request names either one. */
export type LabConfig = Readonly<{ companyId: CompanyId; personId: PersonId }>

export const LabEnvironment = z.object({
  HUB_LAB_COMPANY: CompanyId.optional(),
  HUB_LAB_PERSON: PersonId.optional(),
})

/**
 * The Lab runs only with both variables. With one, the server still starts and the Lab answers that it is not
 * configured, since they are set one at a time.
 */
export function labConfigOf(env: z.output<typeof LabEnvironment>): LabConfig | undefined {
  const companyId = env.HUB_LAB_COMPANY
  const personId = env.HUB_LAB_PERSON
  return companyId && personId ? { companyId, personId } : undefined
}
