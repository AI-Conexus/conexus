import { z } from 'zod'
import { Failure } from './failure.ts'

/**
 * The Mastra Studio mounted in the Hub (card u6-construcao, U4): development only. `HUB_STUDIO` asks
 * for it and `HUB_STUDIO_COMPANY` names the company its conversations belong to (Mastra's routes let
 * the client choose a `resourceId`, and the Hub has not proved the isolation between companies of
 * those routes).
 */
export const StudioEnvironment = z.object({
  HUB_STUDIO: z.literal('1').optional(),
  HUB_STUDIO_COMPANY: z.string().min(1).optional(),
  MASTRA_DEV: z.string().optional(),
})

export type StudioConfig = Readonly<{ company: string }>

function refused(variables: string, reason: string): Failure {
  return new Failure('CONFIG_INVALID', { details: { variables, reason } })
}

/** The address of a Hub run on this machine: plain http, to `localhost` only. */
export function isLocalOrigin(origin: string): boolean {
  const url = URL.parse(origin)
  return url?.protocol === 'http:' && url.hostname === 'localhost'
}

/**
 * Mastra's server lets a request with no auth through when `MASTRA_DEV=true` and the provider has
 * no `authenticateToken` (`@mastra/server` 1.86.0 `helpers-hFdKABRP.js:247-249`): the Hub never
 * starts with it, Studio or not. The Studio starts only on a local origin, never in production.
 */
export function studioConfigOf(
  serve: z.output<typeof StudioEnvironment>,
  publicOrigin: string,
): StudioConfig | undefined {
  if (serve.MASTRA_DEV !== undefined && serve.MASTRA_DEV !== 'false') {
    throw refused('MASTRA_DEV', 'the Hub never starts in Mastra development mode')
  }
  if (serve.HUB_STUDIO === undefined) return undefined
  if (!isLocalOrigin(publicOrigin)) {
    throw refused('HUB_STUDIO', 'the Studio starts only when HUB_PUBLIC_ORIGIN is http://localhost')
  }
  if (serve.HUB_STUDIO_COMPANY === undefined) {
    throw refused('HUB_STUDIO_COMPANY', 'the Studio needs the company its conversations belong to')
  }
  return { company: serve.HUB_STUDIO_COMPANY }
}
