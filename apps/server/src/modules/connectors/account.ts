/**
 * Which account a connection's login is of, as a hash that says nothing of the key: the provider's
 * account of a sign-in, the database a database connection reads, and the fields of pasted keys the
 * connector says name the account (every field when it names none).
 */
import { createHash } from 'node:crypto'
import type { ClientCredentialsAuth } from '@conexus/connector-sdk'

type Fields = Readonly<Record<string, string | undefined>>

function hashOf(values: readonly (string | undefined)[]): string {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex')
}

/** Another user or password of the same database reads the same tables. */
export function databaseAccount(fields: Fields): string {
  return hashOf([fields.host, fields.port, fields.database])
}

export function keysAccount(auth: ClientCredentialsAuth, fields: Fields): string {
  const named = auth.identifiedBy ?? Object.keys(auth.fields).sort()
  return hashOf(named.map((name) => fields[name]))
}

/** A sign-in that reports no account is told apart by nothing: each login is another. */
export function signInAccount(ref: string | null, linkedAt: string): string {
  return hashOf(ref === null ? ['unreported', linkedAt] : ['account', ref])
}
