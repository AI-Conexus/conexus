// The app's migrations in its company's database, applied as its migration login (decision 0046).
import { createHash } from 'node:crypto'
import type { Manifest, Row } from '@conexus/app-contract'
import type { AppLogins } from '@conexus/contracts'
import { appLoginPassword } from '@conexus/contracts'
import { DatabaseUrl } from '../../../infra/database/database.ts'
import { NEON_CALL_BUDGET_MS } from '../../../infra/neon/neon.ts'
import { namesFree, nameTaken } from './app-published.ts'
import type { Context, SqlAnswer } from './app-sql.ts'
import { LEDGER, quoted } from './app-sql.ts'
import { OUTCOME_AFTER, OUTCOME_BEFORE } from './migration-outcome.ts'
import type { RuleBreak } from './migration-rule.ts'
import { ruleBreak } from './migration-rule.ts'

export type AppMigration = Manifest['migrations'][number]
export type MigrateAnswer =
  | { kind: 'DONE'; applied: number }
  | { kind: 'CHANGED'; id: string }
  | { kind: 'NAME_TAKEN'; alias: string }
  | { kind: 'REFUSED_BY_RULE'; rule: RuleBreak }
  | Extract<SqlAnswer, { kind: 'REFUSED' | 'NO_ANSWER' | 'TOO_LARGE' }>

/** The SHA-256 of a migration's statements, which the ledger keeps (decision 0046). */
function migrationDigest(migration: AppMigration): string {
  return createHash('sha256').update(JSON.stringify(migration.statements)).digest('hex')
}

function appliedOf(row: Row) {
  return { id: String(row.id), sha256: String(row.sha256) }
}

/** The address of one of the app's logins, its password derived for this act alone. */
async function asLogin(context: Context, owner: DatabaseUrl, login: string): Promise<DatabaseUrl> {
  const url = new URL(owner.reveal())
  url.username = login
  url.password = await appLoginPassword({ key: context.key, login })
  return DatabaseUrl.parse(url.toString())
}

/**
 * Every pending migration in one transaction with its ledger rows, as the migration login; an
 * applied one whose statements changed refuses them all (decision 0046). One the version does not
 * name is a later version's, kept when Voltar put an earlier one back: its tables stay as they are.
 * The transaction commits only if every value saved before is still there and the previous version
 * still reads and writes (B, 2026-10-27).
 */
export async function migrate(
  context: Context,
  input: {
    owner: DatabaseUrl
    logins: AppLogins
    migrations: readonly AppMigration[]
    aliases: readonly string[]
  },
): Promise<MigrateAnswer> {
  const signal = AbortSignal.timeout(NEON_CALL_BUDGET_MS)
  const { schema, migrateLogin } = input.logins
  const ledger = `${quoted(schema)}.${LEDGER}`
  const url = await asLogin(context, input.owner, migrateLogin)
  const read = await context.transport(url, [{ text: `SELECT id, sha256 FROM ${ledger}` }], signal)
  if (read.kind !== 'DONE') return read
  const digests = new Map(input.migrations.map((one) => [one.id, migrationDigest(one)]))
  const applied = (read.value[0] ?? []).map(appliedOf)
  const changed = applied.find((row) => digests.has(row.id) && digests.get(row.id) !== row.sha256)
  if (changed !== undefined) return { kind: 'CHANGED', id: changed.id }
  const done = new Set(applied.map((row) => row.id))
  const pending = input.migrations.filter((one) => !done.has(one.id))
  if (pending.length === 0) return { kind: 'DONE', applied: 0 }
  // The outcome check cannot see what acts after the transaction: the fixed list refuses it first.
  const rule = ruleBreak(pending)
  if (rule !== undefined) return { kind: 'REFUSED_BY_RULE', rule }
  const ran = await context.transport(
    url,
    [
      OUTCOME_BEFORE,
      ...pending.flatMap((one) => [
        ...one.statements.map((text) => ({ text })),
        {
          text: `INSERT INTO ${ledger} (id, sha256) VALUES ($1, $2)`,
          values: [one.id, digests.get(one.id)],
        },
      ]),
      OUTCOME_AFTER,
      ...namesFree([schema], input.aliases),
    ],
    signal,
  )
  if (ran.kind === 'DONE') return { kind: 'DONE', applied: pending.length }
  return nameTaken(ran) ?? ran
}
