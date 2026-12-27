import { APIError, BASE_ERROR_CODES } from '@better-auth/core/error'
import type { Email } from '@conexus/contracts'
import { PASSWORD_LENGTH, Person } from '@conexus/contracts'
import { z } from 'zod'
import { violatedConstraint } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import type { Auth } from './auth.ts'
import { inLibrary } from './auth-refusals.ts'

// The library's refusals of `createUser` this caller names, translated where the call is made.
const REFUSED: Partial<Record<string, 'INVITATION_PASSWORD_EXISTS' | 'PASSWORD_COMPROMISED'>> = {
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'INVITATION_PASSWORD_EXISTS',
  PASSWORD_COMPROMISED: 'PASSWORD_COMPROMISED',
}
const Refusal = z.object({ body: z.object({ code: z.string() }) })

export type PersonWithPassword = {
  email: Email
  name: string
  password: string
  headers: Headers
}

/**
 * Creates the person with their password and signs them in, in the library's own calls: the admin
 * plugin's `createUser` writes person and account together, with no reset link. It checks the
 * longest password but not the shortest (admin/routes.mjs:196-203), so the minimum is checked here,
 * as the library's own sign-up would, before the call.
 */
export function createPersonWithPasswordOn(auth: Auth) {
  return async (input: PersonWithPassword) => {
    const { email, name, password } = input
    if (password.length < PASSWORD_LENGTH.min) {
      throw APIError.from('BAD_REQUEST', BASE_ERROR_CODES.PASSWORD_TOO_SHORT)
    }
    const created = await inLibrary(() =>
      auth.api
        .createUser({ body: { email, name, password, data: { emailVerified: true } } })
        .catch((error: unknown) => {
          const reason = Refusal.safeParse(error).data?.body.code ?? ''
          const code = REFUSED[reason]
          if (code === undefined) throw error
          throw new Failure(code, { details: { reason }, cause: error })
        }),
    ).catch((error: unknown) => {
      // Two at once pass the library's check; the loser meets the unique address.
      if (violatedConstraint(error) !== undefined) {
        throw new Failure('INVITATION_PASSWORD_EXISTS', { cause: error })
      }
      throw error
    })
    const signedIn = await inLibrary(() =>
      auth.api.signInEmail({
        headers: input.headers,
        body: { email, password },
        returnHeaders: true,
      }),
    )
    return { person: Person.parse(created.user), cookies: signedIn.headers.getSetCookie() }
  }
}
