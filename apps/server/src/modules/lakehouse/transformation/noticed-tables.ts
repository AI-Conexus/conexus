import type { CompanyId, NoticedTable } from '@conexus/contracts'
import { LakeTableName } from '@conexus/contracts'
import type { ReadTx } from '../../../infra/database/database.ts'
import type { TreatmentReads } from './models.ts'
import { markedAndTemplatesOf } from './models.ts'
import { treatmentModel } from './schema.ts'
import { modelNameOf } from './treat-task.ts'

/**
 * For each model of `names`, the table the screen opens (a Silver one with its label, a Gold one by
 * its name), if it still exists; one that left is absent. The bell's notices read it.
 */
export async function noticedTablesOf(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
  names: readonly string[],
): Promise<ReadonlyMap<string, NoticedTable>> {
  const wanted = new Set(names)
  const found = new Map<string, NoticedTable>()
  if (wanted.size === 0) return found
  const { templates } = await markedAndTemplatesOf(reads, tx, companyId)
  for (const { silverName: name, treated } of templates) {
    const key = modelNameOf('silver', name)
    if (wanted.has(key)) found.set(key, { layer: 'silver', name, label: treated.label })
  }
  for (const model of await tx.select({ name: treatmentModel.name }).from(treatmentModel)) {
    const key = modelNameOf('gold', model.name)
    if (wanted.has(key)) found.set(key, { layer: 'gold', name: LakeTableName.parse(model.name) })
  }
  return found
}
