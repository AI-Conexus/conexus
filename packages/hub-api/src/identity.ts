import { z } from 'zod'

/** The session cookie: `__Host-` makes the browser keep it to this origin, over HTTPS, at `/`. */
export const COOKIE_PREFIX = '__Host-conexus_'
export const SESSION_COOKIE = `${COOKIE_PREFIX}session`

export const PersonId = z.string().min(1).brand('PersonId')
export type PersonId = z.infer<typeof PersonId>

export const Email = z.email().brand('Email')
export type Email = z.infer<typeof Email>

export const Person = z.object({ id: PersonId, name: z.string().min(1), email: Email })
export type Person = z.infer<typeof Person>

/** A password's length, which the form checks before it sends and the library again. */
export const PASSWORD_LENGTH = { min: 8, max: 128 } as const
export const Password = z.string().min(PASSWORD_LENGTH.min).max(PASSWORD_LENGTH.max)

/**
 * The codes the Hub's invitation plugin adds to the library's own, with the messages it sends: the
 * server defines them and the web reads them by code, so both take the names from here.
 */
export const INVITATION_CODES = {
  INVITATION_CLOSED: 'This invitation is no longer open',
  INVITATION_PASSWORD_EXISTS: 'This e-mail already has a password',
} as const

/**
 * The codes the Hub's hooks on the library's member endpoints add to the library's own, with the
 * messages they send: the server throws them and the web reads them by code.
 */
export const COMPANY_CODES = {
  PERSON_REMOVAL_PENDING: 'The conversations of the person could not be released yet',
  ROLE_LIST_REFUSED: 'A person holds one role, not a list',
} as const
