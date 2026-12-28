import type { LakeReads } from './infra/aws/aws.ts'
import type { Config } from './infra/config/config.ts'
import type { CopySource } from './modules/connectors/index.ts'
import type { DataDeps } from './modules/data/index.ts'
import { createCompanyData, createDataReads } from './modules/data/index.ts'
import { copiedTablesOf, lakeOf } from './modules/lakehouse/ingestion/index.ts'
import type { createTreatment } from './modules/lakehouse/transformation/index.ts'
import { tablesNamedIn } from './modules/lakehouse/transformation/index.ts'

/** What the data's lake reads need of the copies, the treatment and AWS, given at the Hub's start (card #1647). */
export function dataLakeOf(
  from: Readonly<{
    config: Config
    reads: LakeReads
    source: CopySource
    treatment: Pick<ReturnType<typeof createTreatment>, 'tables' | 'derivedFrom'>
  }>,
): DataDeps['lake'] {
  const { config, reads, source, treatment } = from
  return {
    ...{ lakeOf, readable: config.aws.readable, reads },
    copied: (tx, companyId) => copiedTablesOf(source, tx, companyId),
    ...{ treated: treatment.tables, derivedFrom: treatment.derivedFrom, named: tablesNamedIn },
  }
}

/** The access contract the agents read through, and the Registro de dados its reads leave. */
export function dataOf(deps: DataDeps) {
  return { data: createCompanyData(deps), dataReads: createDataReads(deps) }
}
