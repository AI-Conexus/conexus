import type { CompanyId, ConnectionId } from '@conexus/contracts'
import type { AwsAnswer, LakeId, LakeTables, Where } from '../../../infra/aws/aws.ts'
import type { LakeArea } from '../../../infra/aws/lake-areas.ts'
import type { FailureLog, Scalar } from '../../../infra/failure.ts'
import { Failure } from '../../../infra/failure.ts'
import type { Row } from './lake-copy-write.ts'

type Of = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>

/** The areas that hold a table of a copy's name: the copy's two and its treated one. */
const AREAS_OF_A_COPY = ['raw', 'bronze', 'silver'] as const satisfies readonly LakeArea[]

export function awsDown(
  log: FailureLog,
  at: Pick<Of, 'companyId'> & Partial<Pick<Of, 'connectionId'>>,
  call: string,
  answer: AwsAnswer<unknown>,
): never {
  const said: Record<string, Scalar> = { companyId: at.companyId, call, answer: answer.kind }
  if (at.connectionId !== undefined) said.connectionId = at.connectionId
  log.error(
    answer.kind === 'REFUSED' ? { ...said, code: answer.code } : said,
    'COPY_AWS_UNAVAILABLE',
  )
  throw new Failure('COPY_AWS_UNAVAILABLE')
}

/**
 * An unmarked table's three areas and its stopping point, the AWS first and the row after: a table
 * or a point AWS does not have counts as gone, so a repeat ends what an interrupted one began.
 * A table's three areas go together, a person waiting on them (card #2423); one table after the
 * other, for AWS's pace. Nothing is dropped under an open round.
 */
export async function dropTables(
  deps: Readonly<{ tables: LakeTables; log: FailureLog }>,
  at: Of,
  lake: Readonly<{ where: Where; lakeId: LakeId }>,
  removed: readonly Pick<Row, 'name' | 'silverName'>[],
) {
  for (const { name, silverName } of removed) {
    const answers = await Promise.all(
      AREAS_OF_A_COPY.map((namespace) => {
        const table = { namespace, name: namespace === 'silver' ? (silverName ?? name) : name }
        return deps.tables.drop(lake.where, lake.lakeId, table)
      }),
    )
    // Judged once every call has ended, so none is left running under a refusal.
    for (const answer of answers)
      if (answer.kind !== 'DONE') awsDown(deps.log, at, 'DeleteTable', answer)
    const point = await deps.tables.forget(lake.where, at.connectionId, name)
    if (point.kind !== 'DONE') awsDown(deps.log, at, 'ForgetStoppingPoint', point)
  }
}
