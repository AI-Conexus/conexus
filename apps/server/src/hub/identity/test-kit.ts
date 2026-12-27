import type { Config } from '../../infra/config/config.ts'
import type { Database } from '../../infra/database/database.ts'
import type { SendMail } from '../../infra/mail/mail.ts'
import { silent } from '../../testing/test-database.ts'
import type { ProjectApps } from './project-apps.ts'
import { createIdentity } from './public.ts'

/** The identity a test Hub starts with, with no log. */
export function testIdentity(deps: { database: Database; config: Config; sendMail: SendMail }) {
  return createIdentity({ ...deps, log: silent })
}

/** A mail port for a test that builds the library alone and must send nothing. */
export const NO_MAIL: SendMail = async () => {
  throw new Error('this test sends no mail')
}

/** The apps port for a test that builds the library alone and never writes an invitation. */
export function NO_APPS(): ProjectApps {
  throw new Error('this test uses no apps')
}

/** The conversations port for a test that builds the library alone and never takes a person out. */
export function NO_RELEASE(): never {
  throw new Error('this test releases no conversations')
}

/** The person port for a test that builds the library alone and never takes an invitation's password. */
export function NO_PERSON(): never {
  throw new Error('this test makes no person with a password')
}
