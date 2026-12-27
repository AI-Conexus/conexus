import assert from 'node:assert/strict'
import type { CompanyId } from '@conexus/contracts'
import { LakeRunId } from '@conexus/contracts'
import type { CopyTasks } from '../../../infra/aws/aws.ts'
import { createAws, RunParameter, runParameterName } from '../../../infra/aws/aws.ts'
import type { Config } from '../../../infra/config/config.ts'
import { silent } from '../../../testing/test-database.ts'

type On = Readonly<{
  companyId: CompanyId
  config: Config
  rows: (statement: string, values?: unknown[]) => Promise<Record<string, unknown>[]>
}>

export function parameterOf(on: Pick<On, 'companyId'>, run: string) {
  return runParameterName(on.companyId, run)
}

/**
 * Closed rounds written as an image with no `parameter_left` writes them, so the column's default
 * marks them. Newest first, all older than any round the test starts.
 */
export async function plantClosed(on: On, connection: string, count: number) {
  const runs = Array.from({ length: count }, () => LakeRunId.parse(crypto.randomUUID()))
  await on.rows(
    `insert into copies.lake_run (id, company_id, connection_id, started_at, ended_at, outcome, whole, attempt)
     select run, $2, $3, at, at, 'COMPLETE', false, 1
       from unnest($1::uuid[]) with ordinality as planted (run, n),
            lateral (select now() - make_interval(days => 1, mins => n::int) as at) as ended`,
    [runs, on.companyId, connection],
  )
  return runs
}

/** The round's parameter in AWS, as its start writes it. */
export async function writeParameter(on: On, run: string) {
  const { account, region } = on.config.aws
  const tasks = createAws({ config: on.config, log: silent }).tasks
  const name = RunParameter.parse(parameterOf(on, run))
  const where = { company: on.companyId, account, region }
  assert.equal((await tasks.putRun(where, { name, spec: '{}' })).kind, 'DONE')
}

/** Closed rounds whose parameter is still in AWS, newest first. */
export async function leftRounds(on: On, connection: string, count: number) {
  const runs = await plantClosed(on, connection, count)
  for (const run of runs) await writeParameter(on, run)
  return runs
}

/** How many rounds of the connection still hold their mark. */
export async function marksOf(on: On, connection: string): Promise<number> {
  const [row] = await on.rows(
    `select count(*)::int as n from copies.lake_run where connection_id = $1 and parameter_left`,
    [connection],
  )
  return Number(row?.n)
}

/** The Hub's tasks port with `before` run ahead of each delete of a parameter. */
export function beforeEachDelete(before: () => void | Promise<void>) {
  return (real: CopyTasks): CopyTasks => ({
    ...real,
    async deleteRun(...asked) {
      await before()
      return real.deleteRun(...asked)
    },
  })
}
