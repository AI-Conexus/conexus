// What every Google connector shares: the login, whose account it is, and how Google says no.
// A file, never a folder: each folder of `src/` is a connector.
import type {
  CredentialClass,
  Failure,
  Native,
  OAuth2CodeAuth,
  ProviderAnswer,
} from '@conexus/connector-sdk'
import {
  AccountRef,
  failedBy,
  isOk,
  nativeOf,
  oauth2Code,
  rfc6749Answer,
} from '@conexus/connector-sdk'
import { z } from 'zod'

export const GOOGLE_ORIGIN = 'https://www.googleapis.com'

// An address is no `AccountRef`, so the account is Google's own id and the address is its name.
const GooglePerson = z
  .object({ sub: z.string().min(1), email: z.string().min(1) })
  .transform(({ sub, email }) => ({ ref: AccountRef.parse(sub), label: email }))

export const googleWho = { path: '/oauth2/v3/userinfo', answer: GooglePerson } as const

/**
 * developers.google.com/identity/protocols/oauth2/web-server. `access_type=offline` asks for the
 * renewal key, and `prompt=consent` makes Google send one again on a second login. Google's own
 * revoke call carries the token in a form, which the core has no shape for: Desligar forgets the keys.
 *
 * With `picker`, the consent is followed by Google's file picker, filtered to one kind of file, and
 * the grant reaches the picked files only (developers.google.com/workspace/drive/picker/guides/overview-desktop).
 * It asks no `openid email`: the connector reads whose account it is from its own API.
 */
export function googleLogin(o: {
  scopes: readonly string[]
  credentialClass: CredentialClass
  picker?: Readonly<{ mimeType: string }> & NonNullable<OAuth2CodeAuth['filePick']>
}): OAuth2CodeAuth {
  const { picker } = o
  return oauth2Code({
    credentialClass: o.credentialClass,
    app: { from: 'installation' },
    authorize: {
      url: 'https://accounts.google.com/o/oauth2/v2/auth',
      pkce: 'S256',
      params: {
        access_type: 'offline',
        prompt: 'consent',
        // `openid email` only so the Hub learns whose account it is.
        scope: [...(picker === undefined ? ['openid email'] : []), ...o.scopes].join(' '),
        ...(picker === undefined
          ? {}
          : { trigger_onepick: 'true', allow_multiple: 'true', mimetypes: picker.mimeType }),
      },
    },
    token: { origin: 'https://oauth2.googleapis.com', path: '/token' },
    answer: rfc6749Answer,
    refusals: { grant: ['invalid_grant'], app: ['invalid_client'] },
    ...(picker === undefined ? {} : { filePick: { choose: picker.choose, none: picker.none } }),
  })
}

/** The error body of Google's APIs: `{ error: { code, message, status, errors: [{ reason }] } }`. */
const Refusal = z.looseObject({
  error: z.looseObject({
    message: z.string().optional(),
    status: z.string().optional(),
    errors: z
      .array(z.looseObject({ reason: z.string().optional(), message: z.string().optional() }))
      .optional(),
  }),
})

function located(body: unknown): Pick<Native, 'code' | 'message'> {
  const found = Refusal.safeParse(body)
  if (!found.success) return { code: null, message: null }
  const { error } = found.data
  // Google says the cause twice, in different words: both reach whoever reads the refusal.
  const said = new Set([error.message, ...(error.errors ?? []).map((one) => one.message)])
  said.delete(undefined)
  return {
    code: error.errors?.[0]?.reason ?? error.status ?? null,
    message: said.size === 0 ? null : [...said].join(' '),
  }
}

/** Google says "slow down" with a 403 as well as a 429: these are the reasons it gives for the 403. */
const RATE_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded'])

/** A status outside 2xx: a 401 is a key ended early, the Hub renews once and repeats; a missing scope asks for a new login; a 403 for the rate is a wait; the rest is the core's table. */
export function googleFailureOf(answer: ProviderAnswer): Failure | null {
  if (isOk(answer.status)) return null
  const native = nativeOf(answer, located)
  if (answer.status === 401) return { kind: 'TOKEN_EXPIRED', native }
  // A box left unticked at the login: only a new login grants it.
  if (native.code === 'insufficientPermissions') return { kind: 'AUTH_REFUSED', native }
  if (answer.status === 403 && native.code !== null && RATE_REASONS.has(native.code))
    return { kind: 'BUSY', native, waitMs: answer.retryAfterMs ?? null }
  return failedBy(answer, native)
}

/**
 * The operations of the Agenda and of Gmail read it for an answer whose body it cannot parse.
 * Google's own error guides: developers.google.com/workspace/calendar/api/guides/errors and
 * developers.google.com/workspace/gmail/api/guides/handle-errors.
 */
export { located as googleLocated }
