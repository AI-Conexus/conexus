// A Projeto's published lake data in its company's database: the place the lake's publisher writes
// and the app only reads, the names it keeps from the app's own tables, and what leaves it.
import type { Statement } from '@conexus/app-contract'
import { appCheckLogin, appLogin, dataSchema, publishLogin } from '@conexus/contracts'
import type { DatabaseUrl } from '../../../infra/database/database.ts'
import { NEON_CALL_BUDGET_MS } from '../../../infra/neon/neon.ts'
import type { AppIds, Context, SqlAnswer } from './app-sql.ts'
import { quoted } from './app-sql.ts'

/**
 * The publisher's limit on each statement (0047's place for a login's limits): twice the minute
 * past which a million rows' `COPY` is already wrong, so past it a session is stuck, not slow.
 */
const PUBLISH_STATEMENT_TIMEOUT_MS = 120_000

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
    { text: `ALTER ROLE ${publisher} SET statement_timeout = ${PUBLISH_STATEMENT_TIMEOUT_MS}` },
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

/** The SQLSTATE of `namesFree`: a relation holds a name the app reads lake data by. */
const NAME_TAKEN = 'CX003'

/**
 * Raises `NAME_TAKEN`, naming it, when a table, view or sequence of the schemas has one of the
 * names: it would answer for the lake data the app reads by that name.
 */
export function namesFree(schemas: readonly string[], aliases: readonly string[]): Statement[] {
  return [
    {
      text: `SELECT set_config('conexus.schemas', $1, true), set_config('conexus.aliases', $2, true)`,
      values: [schemas.join(','), aliases.join(',')],
    },
    {
      text: `DO $$
        DECLARE taken text;
        BEGIN
          SELECT c.relname INTO taken FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = ANY (string_to_array(current_setting('conexus.schemas'), ','))
              AND c.relname = ANY (string_to_array(current_setting('conexus.aliases'), ','))
              AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
            LIMIT 1;
          IF taken IS NOT NULL THEN
            RAISE EXCEPTION 'a data name is taken' USING ERRCODE = '${NAME_TAKEN}', TABLE = taken;
          END IF;
        END $$`,
    },
  ]
}

export type SettleAnswer =
  | { kind: 'DONE'; dropped: number }
  | { kind: 'NAME_TAKEN'; alias: string }
  | Extract<SqlAnswer, { kind: 'REFUSED' | 'NO_ANSWER' | 'TOO_LARGE' }>

/** The alias `namesFree` named when it refused the transaction. */
export function nameTaken(answer: SqlAnswer) {
  return answer.kind === 'REFUSED' && answer.code === NAME_TAKEN
    ? ({ kind: 'NAME_TAKEN', alias: String(answer.table) } as const)
    : undefined
}

/**
 * Drops the published data no alias names, as the publisher, whose tables they are; the refusal of
 * a taken name comes before any drop.
 */
export async function settleData(
  context: Context,
  owner: DatabaseUrl,
  app: AppIds,
  aliases: readonly string[],
): Promise<SettleAnswer> {
  const signal = AbortSignal.timeout(NEON_CALL_BUDGET_MS)
  const data = dataSchema(app.projectId)
  const schemas = [appLogin(app.projectId).schema, appCheckLogin(app.projectId).schema]
  const undeclared = `SELECT tablename FROM pg_tables WHERE schemaname = current_setting('conexus.data')
    AND NOT tablename = ANY (string_to_array(current_setting('conexus.aliases'), ','))`
  const statements: Statement[] = [
    ...namesFree(schemas, aliases),
    { text: `SELECT set_config('conexus.data', $1, true)`, values: [data] },
    { text: `SET LOCAL ROLE ${quoted(publishLogin(app.companyId))}` },
    { text: `SELECT count(*)::int AS dropped FROM (${undeclared}) AS gone` },
    {
      text: `DO $$
        DECLARE gone text;
        BEGIN
          FOR gone IN ${undeclared} LOOP
            EXECUTE format('DROP TABLE %I.%I', current_setting('conexus.data'), gone);
          END LOOP;
        END $$`,
    },
  ]
  const ran = await context.transport(owner, statements, signal)
  if (ran.kind !== 'DONE') return nameTaken(ran) ?? ran
  return { kind: 'DONE', dropped: Number(ran.value.at(-2)?.[0]?.dropped) }
}
