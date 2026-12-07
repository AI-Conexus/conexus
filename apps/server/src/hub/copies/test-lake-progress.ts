import { runProgressKey, stateBucketName } from '../../platform/aws.ts'
import { CopyTaskProgress } from './lake-task.ts'
import type { On } from './test-lake-list.ts'

/** What the round's task left as its progress object, in the double's state bucket. */
export function said(on: On, run: string, text: string) {
  const { account, region } = on.config.aws
  const key = `${stateBucketName(account, region)}/${runProgressKey(on.companyId, run)}`
  on.aws.putObject(key, text)
}

/** The object as the task writes it, each table's name, state and rows read, held to the contract. */
export function written(on: On, run: string, tables: [string, string, number][]) {
  const body = { tables: tables.map(([name, state, read]) => ({ name, state, read })) }
  said(on, run, JSON.stringify(CopyTaskProgress.parse(body)))
}
