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
