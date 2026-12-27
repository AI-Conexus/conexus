import { MachineTemplate } from '@conexus/agents/e2b'
import { z } from 'zod'
import { Secret } from '../crypto/secret.ts'

/** Starts, wakes and kills the build machines; `createMachines` reveals it into the E2B client (S36). */
export type E2bApiKey = Secret<'E2bApiKey'>
export const E2bApiKey = {
  parse(value: string): E2bApiKey {
    return new Secret('E2bApiKey', value)
  },
}

/**
 * A random id each installation (production, a developer's copy) gets once, put in its machines' names
 * and marks so one never attaches or sweeps another's (S36). Never the public host.
 */
export const InstallationId = z
  .string()
  .regex(/^[a-z0-9]{16,32}$/)
  .brand('InstallationId')
export type InstallationId = z.infer<typeof InstallationId>

export const MachineEnvironment = z.object({
  HUB_INSTALLATION_ID: InstallationId,
  HUB_E2B_API_KEY_FILE: z.string().min(1),
  HUB_E2B_TEMPLATE: MachineTemplate,
})
