import { APIError, BASE_ERROR_CODES } from '@better-auth/core/error'
import type { Email } from '@conexus/hub-api'
import { PASSWORD_LENGTH, Person } from '@conexus/hub-api'
import { violatedConstraint } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import type { Auth } from './auth.ts'
import { inLibrary, refusedAs } from './auth-refusals.ts'

/**
 * Creates the person with their password and signs them in, in the library's own calls: the admin
 * plugin's `createUser` writes person and account together, with no reset link. It checks the
 * longest password but not the shortest (admin/routes.mjs:196-203), so the minimum is checked here,
 * as the library's own sign-up would, before the call.
 */
export function createPersonWithPasswordOn(auth: Auth) {
  return async (input: { email: Email; name: string; password: string; headers: Headers }) => {
    const { email, name, password } = input
    if (password.length < PASSWORD_LENGTH.min) {
      throw APIError.from('BAD_REQUEST', BASE_ERROR_CODES.PASSWORD_TOO_SHORT)
    }
    const created = await inLibrary(() =>
      refusedAs(
        () =>
          auth.api.createUser({ body: { email, name, password, data: { emailVerified: true } } }),
        {
          USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'INVITATION_PASSWORD_EXISTS',
          PASSWORD_COMPROMISED: 'PASSWORD_COMPROMISED',
        },
      ),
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
