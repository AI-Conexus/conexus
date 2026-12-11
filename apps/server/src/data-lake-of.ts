import { copiedTablesOf, lakeOf } from './hub/copies/public.ts'
import type { DataDeps } from './hub/data/public.ts'
import type { createTreatment } from './hub/treatment/public.ts'
import { tablesNamedIn } from './hub/treatment/public.ts'
import type { LakeReads } from './platform/aws.ts'
import type { Config } from './platform/config.ts'

/** What the data's lake reads need of the copies, the treatment and AWS, given at the Hub's start (card #1647). */
export function dataLakeOf(
  from: Readonly<{
    config: Config
    reads: LakeReads
    treatment: Pick<ReturnType<typeof createTreatment>, 'tables'>
  }>,
): DataDeps['lake'] {
  const { config, reads, treatment } = from
  return {
    ...{ lakeOf, readable: config.aws.readable, copied: copiedTablesOf, reads },
    ...{ treated: treatment.tables, named: tablesNamedIn },
  }
}
