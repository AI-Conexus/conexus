// What the Atlassian connectors share: the login at auth.atlassian.com, the API gateway, and how
// Jira says no. A file, never a folder: each folder of `src/` is a connector.
import type {
  CredentialClass,
  Failure,
  Native,
  OAuth2CodeAuth,
  ProviderAnswer,
} from '@conexus/connector-sdk'
import { failedBy, isOk, nativeOf, oauth2Code, rfc6749Answer } from '@conexus/connector-sdk'
import { z } from 'zod'

/** Calls made with an OAuth 2.0 (3LO) token go to the gateway, never to the site's own address. */
export const ATLASSIAN_API = 'https://api.atlassian.com'
export const ATLASSIAN_AUTH = 'https://auth.atlassian.com'

/**
 * developer.atlassian.com/cloud/jira/platform/oauth-2-3lo-apps/, read 2026-12-19: the page with
 * `audience=api.atlassian.com` and `prompt=consent`, the token at `auth.atlassian.com/oauth/token`,
 * and `offline_access` for the renewal key. Renewal keys rotate: each renewal sends a new one and
 * disables the one it used, so the credential is `EXCLUSIVE`. A dead renewal key is a 403
 * `invalid_grant`. The page sends the exchange as JSON; the kit sends a form, as Nango does
 * (`oauth2.client.ts:93`): unproven until the first real login. The page names no PKCE and no app
 * error; `invalid_client` and `unauthorized_client` are RFC 6749 §5.2's. Atlassian documents no
 * revoke call: Desligar forgets the keys.
 */
export function atlassianLogin(o: {
  scopes: readonly string[]
  credentialClass: CredentialClass
}): OAuth2CodeAuth {
  return oauth2Code({
    credentialClass: o.credentialClass,
    app: { from: 'installation' },
    authorize: {
      url: `${ATLASSIAN_AUTH}/authorize`,
      pkce: 'S256',
      params: {
        audience: 'api.atlassian.com',
        prompt: 'consent',
        scope: [...o.scopes, 'offline_access'].join(' '),
      },
    },
    token: { origin: ATLASSIAN_AUTH, path: '/oauth/token' },
    answer: rfc6749Answer,
    refusals: { grant: ['invalid_grant'], app: ['invalid_client', 'unauthorized_client'] },
  })
}

/** Jira's error body, `ErrorCollection` of its OpenAPI: `{ errorMessages: [...], errors: { field: message } }`. */
const Refusal = z.looseObject({
  errorMessages: z.array(z.string()).optional(),
  errors: z.record(z.string(), z.string()).optional(),
})

function located(body: unknown): Pick<Native, 'code' | 'message'> {
  const found = Refusal.safeParse(body)
  if (!found.success) return { code: null, message: null }
  const said = [...(found.data.errorMessages ?? []), ...Object.values(found.data.errors ?? {})]
  return { code: null, message: said.length === 0 ? null : said.join(' ') }
}

/** A status outside 2xx: a 401 is a key ended early, the Hub renews once and repeats; the rest is the core's table, a 429 a wait. */
export function atlassianFailureOf(answer: ProviderAnswer): Failure | null {
  if (isOk(answer.status)) return null
  const native = nativeOf(answer, located)
  if (answer.status === 401) return { kind: 'TOKEN_EXPIRED', native }
  return failedBy(answer, native)
}

export { located as atlassianLocated }
