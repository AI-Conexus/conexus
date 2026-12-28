// What every Google connector shares: the login, whose account it is, and how Google says no.
// A file, never a folder: each folder of `src/` is a connector.
import type {
  Answered,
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
  shapeOf,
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

// The causes of a refusal, where Drive puts them (`errors`) and where Sheets does (`details`).
const Causes = z.array(z.looseObject({ reason: z.string().optional() }))
const Caused = z.looseObject({
  error: z.looseObject({ errors: Causes.optional(), details: Causes.optional() }),
})

function causesOfBody(body: unknown): ReadonlySet<string | undefined> {
  const { errors = [], details = [] } = Caused.safeParse(body).data?.error ?? {}
  return new Set([...errors, ...details].map(({ reason }) => reason))
}

/** The wait when Google limits and names none: it counts the reads of each minute. */
const RATE_WAIT_MS = 60_000

/** A limit a 403 names where `googleFailureOf` does not look: in `details` (Sheets), the day's, or a quota (YouTube, Search Console). */
const LIMIT_CAUSES = ['RATE_LIMIT_EXCEEDED', 'dailyLimitExceeded', 'quotaExceeded']

/**
 * Google's refusals, and ours of a 403 that refuses nothing of the account: an API the installation's project never
 * enabled, a scope the login lacks, or a limit. Read as the refusal of one thing of the account, any would
 * have a copy take every table of it as gone from the source.
 */
function googleReadFailureOf(answer: ProviderAnswer): Failure | null {
  if (answer.status === 403) {
    const causes = causesOfBody(answer.body)
    const native = nativeOf(answer, located)
    if (causes.has('accessNotConfigured') || causes.has('SERVICE_DISABLED'))
      return { kind: 'UNREADABLE', native }
    if (causes.has('ACCESS_TOKEN_SCOPE_INSUFFICIENT')) return { kind: 'AUTH_REFUSED', native }
    if (LIMIT_CAUSES.some((cause) => causes.has(cause)))
      return { kind: 'BUSY', native, waitMs: answer.retryAfterMs ?? RATE_WAIT_MS }
  }
  const failure = googleFailureOf(answer)
  if (failure?.kind !== 'BUSY') return failure
  return { ...failure, waitMs: failure.waitMs ?? RATE_WAIT_MS }
}

/** The answer of a read: its refusal, or its body as `output` reads it. */
export function googleRead<O>(answer: ProviderAnswer, output: z.ZodType<O>): Answered<O> {
  const failure = googleReadFailureOf(answer)
  if (failure !== null) return failure
  const parsed = output.safeParse(answer.body)
  if (parsed.success) return { kind: 'OK', value: parsed.data }
  const native = nativeOf(answer, located)
  return { kind: 'UNREADABLE', native: { ...native, reason: shapeOf(parsed.error, answer.body) } }
}
