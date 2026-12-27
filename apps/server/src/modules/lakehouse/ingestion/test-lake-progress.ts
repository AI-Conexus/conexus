import { runProgressKey, stateBucketName } from '../../../infra/aws/aws.ts'
import { CopyTaskProgress } from './lake-task.ts'
import type { On } from './test-lake-list.ts'

/** What the round's task left as its progress object, in the double's state bucket. */
export function said(on: On, run: string, text: string) {
  const { account, region } = on.config.aws
  const key = `${stateBucketName(account, region)}/${runProgressKey(on.companyId, run)}`
  on.aws.putObject(key, text)
}

type Said = [name: string, state: string, read: number, start?: string, end?: string | null]

/** The object as the task writes it, each table's name, state, rows and times, held to the contract. */
export function written(on: On, run: string, tables: Said[]) {
  const body = {
    tables: tables.map(([name, state, read, startedAt = null, endedAt = null]) => ({
      ...{ name, state, read },
      ...{ startedAt, endedAt },
    })),
  }
  said(on, run, JSON.stringify(CopyTaskProgress.parse(body)))
}
