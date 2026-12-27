import { z } from 'zod'
import { Secret } from '../crypto/secret.ts'

/** The zone every bridge's name hangs from (founder, 2026-12-17: `conexus.fun`, the current account). */
export const BridgeDomain = z
  .string()
  .regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/)
  .brand('BridgeDomain')
export type BridgeDomain = z.infer<typeof BridgeDomain>

const CloudflareId = z.string().regex(/^[0-9a-f]{32}$/)
export const CloudflareAccountId = CloudflareId.brand('CloudflareAccountId')
export const CloudflareZoneId = CloudflareId.brand('CloudflareZoneId')

export type BridgesConfig = Readonly<{
  accountId: z.infer<typeof CloudflareAccountId>
  zoneId: z.infer<typeof CloudflareZoneId>
  domain: BridgeDomain
  /** The bridges' own token: Tunnel, Access apps and policies, service tokens, and DNS in the one zone. */
  token: Secret<'CloudflareBridgesToken'>
}>

export const BridgesEnvironment = z.object({
  HUB_CLOUDFLARE_BRIDGES_ACCOUNT_ID: CloudflareAccountId.optional(),
  HUB_CLOUDFLARE_BRIDGES_ZONE_ID: CloudflareZoneId.optional(),
  HUB_CLOUDFLARE_BRIDGES_DOMAIN: BridgeDomain.optional(),
  HUB_CLOUDFLARE_BRIDGES_TOKEN_FILE: z.string().min(1).optional(),
})

/**
 * The bridges are on or off as one: with none of the four variables the Hub runs and a bridge link
 * answers 503; with some of them it refuses to start. `read` reads the token's file.
 */
export function bridgesConfigOf(
  env: z.output<typeof BridgesEnvironment>,
  read: (variable: string, path: string) => string,
): BridgesConfig | undefined | 'PARTIAL' {
  const accountId = env.HUB_CLOUDFLARE_BRIDGES_ACCOUNT_ID
  const zoneId = env.HUB_CLOUDFLARE_BRIDGES_ZONE_ID
  const domain = env.HUB_CLOUDFLARE_BRIDGES_DOMAIN
  const file = env.HUB_CLOUDFLARE_BRIDGES_TOKEN_FILE
  if (accountId && zoneId && domain && file) {
    const token = new Secret(
      'CloudflareBridgesToken',
      read('HUB_CLOUDFLARE_BRIDGES_TOKEN_FILE', file),
    )
    return { accountId, zoneId, domain, token }
  }
  return accountId || zoneId || domain || file ? 'PARTIAL' : undefined
}
