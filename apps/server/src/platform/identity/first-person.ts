import { runWithTransaction } from '@better-auth/core/context'
import type { Email } from '@conexus/contracts'
import { Person } from '@conexus/contracts'
import type { PublicOrigin } from '../../infra/config/config.ts'
import type { Database } from '../../infra/database/database.ts'
import { transactionLock } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import { INSTALLATION_ADMINISTRATOR } from './admission.ts'
import type { Auth } from './auth.ts'
import { adapterOver, hasPassword, linkTokenOf, storedAddress } from './auth.ts'
import { forgetLinks } from './auth-hooks.ts'
import { SET_PASSWORD_PAGE } from './messages.ts'

export type FirstPerson = (input: { name: string; email: Email }) => Promise<{ link: string }>

/** The person already there who has not set a password yet, or nothing; anyone else refuses. */
async function waitingPerson(auth: Auth, email: Email) {
  const { internalAdapter } = await auth.$context
  const people = Person.array().parse(await internalAdapter.listUsers(2))
  const [only] = people
  const same = only?.email === storedAddress(email) ? only : undefined
  const withPassword = same ? await hasPassword(auth, same.id) : false
  if (people.length > 1 || (only !== undefined && (same === undefined || withPassword))) {
    throw new Failure('FIRST_PERSON_EXISTS')
  }
  return same
}

export function createFirstPerson(deps: {
  auth: Auth
  database: Database
  publicOrigin: PublicOrigin
}): FirstPerson {
  // No person exists yet to scope the command: the installation's, which the library joins.
  return ({ name, email }) =>
    deps.database.installation(
      async (tx) =>
        await runWithTransaction(adapterOver(deps.auth, tx), async () => {
          // Two runs at once would each see an empty installation; the second waits here.
          await transactionLock(tx, 'conexus.first-person')
          const same = await waitingPerson(deps.auth, email)
          if (same === undefined) {
            await deps.auth.api.createUser({
              body: { name, email, role: INSTALLATION_ADMINISTRATOR },
            })
          } else await forgetLinks(tx, same.id)
          const token = await linkTokenOf(() =>
            deps.auth.api.requestPasswordReset({ body: { email } }),
          )
          return { link: `${deps.publicOrigin}${SET_PASSWORD_PAGE}#token=${token}` }
        }),
    )
}
