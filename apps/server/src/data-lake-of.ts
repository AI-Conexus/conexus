import { copiedTablesOf, lakeOf } from './hub/copies/public.ts'
import type { DataDeps } from './hub/data/public.ts'
import type { createTreatment } from './hub/treatment/public.ts'
import { tablesNamedIn } from './hub/treatment/public.ts'
import type { Config } from './platform/config.ts'

/** What the data's lake reads need of the copies, the treatment and AWS, given at the Hub's start (card #1647). */
export function dataLakeOf(
  from: Readonly<{
    config: Config
    reads: DataDeps['lake']['reads']
    treatment: Pick<ReturnType<typeof createTreatment>, 'built'>
    lakeChanged: DataDeps['lake']['reconcile']
  }>,
): DataDeps['lake'] {
  const { config, reads, treatment, lakeChanged } = from
  return {
    ...{ lakeOf, readable: config.aws.readable, copied: copiedTablesOf, reads },
    ...{ built: (...args) => treatment.built(...args), named: tablesNamedIn },
    reconcile: lakeChanged,
  }
}
