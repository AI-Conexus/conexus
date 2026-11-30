import type { Row, Statement } from '@conexus/app-contract'
import type { CompanyId, ProjectId } from '@conexus/hub-api'
import { appLoginPassword, dataSchema, publishLogin } from '@conexus/hub-api'
import type { DatabaseUrl } from './database.ts'

/** What PostgreSQL said to one transaction: a SQLSTATE left no effect; silence may have left it. */
export type SqlAnswer =
  | { kind: 'DONE'; value: Row[][] }
  | {
      kind: 'REFUSED'
      code: string
      table?: string
      column?: string
      constraint?: string
      /** For the model's edge alone: never a log or a span (security S41, S42). */
      message?: string
    }
  /** `cause` names what went silent (an error's name or class), never its message. */
  | { kind: 'NO_ANSWER'; cause?: string }
  /** A read whose reply passed the cap: only a read ever gets it (code C59). */
  | { kind: 'TOO_LARGE' }

/** One statement's answer: its columns with the type's OID, whatever their names, and its rows as arrays. */
export type ReadResult = { columns: { name: string; typeId: number }[]; rows: unknown[][] }

/** A read-only call's answer: one result for each of its statements, in order. */
export type SqlRead = { kind: 'READ'; results: ReadResult[] }

/** Runs the statements in one transaction as the URL's login, all or none; a read-only one answers with its columns. */
export type SqlTransport = {
  (url: DatabaseUrl, statements: readonly Statement[], signal: AbortSignal): Promise<SqlAnswer>
  (
    url: DatabaseUrl,
    statements: readonly Statement[],
    signal: AbortSignal,
    options: Readonly<{ readOnly: true }>,
  ): Promise<Exclude<SqlAnswer, { kind: 'DONE' }> | SqlRead>
}

/** A SQL reply past this is silence: the Hub's own statements read a few rows (code C59). */
export const REPLY_CAP_BYTES = 1024 * 1024

/** An identifier as SQL reads it: the Projeto's id keeps its case. */
export function quoted(name: string): string {
  return `"${name.replaceAll('"', '""')}"`
}

/** The ledger of the app's migrations, in its schema; the run login cannot read it. */
export const LEDGER = 'conexus_migration'

export type Context = { transport: SqlTransport; key: string }

/** SQLSTATEs of a role a second turn made: found already, or both inserting its name at once. */
const ROLE_RACE = new Set(['42710', '23505'])

/** The act again when a second turn made one of its roles between the look and the act. */
export async function retriedOnce(act: () => Promise<SqlAnswer>): Promise<SqlAnswer> {
  const first = await act()
  return first.kind === 'REFUSED' && ROLE_RACE.has(first.code) ? act() : first
}

export async function existingRoles(
  context: Context,
  owner: DatabaseUrl,
  names: string[],
  signal: AbortSignal,
) {
  const found = await context.transport(
    owner,
    [{ text: 'SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])', values: [names] }],
    signal,
  )
  if (found.kind !== 'DONE') return found
  const existing = new Set(found.value[0]?.map((row) => String(row.rolname)))
  return { kind: 'DONE', names: existing } as const
}

export type AppIds = Readonly<{ companyId: CompanyId; projectId: ProjectId }>

/**
 * The place of the Projeto's published lake data, run as the owner once the logins exist: the
 * company's publisher owns the tables, `readers` only read them, today's and later ones, and nobody
 * makes a temporary table but the publisher and the `makers`, whose migrations need them to check
 * their outcome (`migration-outcome.ts`). Repeatable.
 */
export function publishedPlace(
  owner: DatabaseUrl,
  ids: AppIds,
  access: Readonly<{ readers: readonly string[]; makers: readonly string[] }>,
): Statement[] {
  const database = quoted(new URL(owner.reveal()).pathname.slice(1))
  const publisher = quoted(publishLogin(ids.companyId))
  const schema = quoted(dataSchema(ids.projectId))
  const readers = access.readers.map(quoted).join(', ')
  const makers = [publisher, ...access.makers.map(quoted)].join(', ')
  return [
    { text: 'RESET ROLE' },
    { text: `GRANT ${publisher} TO CURRENT_USER WITH INHERIT FALSE, SET TRUE` },
    { text: `REVOKE TEMPORARY ON DATABASE ${database} FROM PUBLIC` },
    { text: `GRANT TEMPORARY ON DATABASE ${database} TO ${makers}` },
    { text: `CREATE SCHEMA IF NOT EXISTS ${schema}` },
    { text: `GRANT USAGE, CREATE ON SCHEMA ${schema} TO ${publisher}` },
    { text: `GRANT USAGE ON SCHEMA ${schema} TO ${readers}` },
    // As the publisher: `FOR ROLE` is refused to an owner that only holds it by SET.
    { text: `SET LOCAL ROLE ${publisher}` },
    { text: `ALTER DEFAULT PRIVILEGES IN SCHEMA ${schema} GRANT SELECT ON TABLES TO ${readers}` },
    { text: `GRANT SELECT ON ALL TABLES IN SCHEMA ${schema} TO ${readers}` },
    { text: 'RESET ROLE' },
  ]
}

/** `CREATE ROLE` for each of the logins the server does not have yet, or the answer that stopped the look. */
export async function missingLogins(
  context: Context,
  owner: DatabaseUrl,
  logins: string[],
  signal: AbortSignal,
) {
  const roles = await existingRoles(context, owner, logins, signal)
  if (roles.kind !== 'DONE') return roles
  const created: Statement[] = []
  for (const login of logins) {
    if (roles.names.has(login)) continue
    const password = await appLoginPassword({ key: context.key, login })
    created.push({ text: `CREATE ROLE ${quoted(login)} LOGIN PASSWORD '${password}'` })
  }
  return created
}
