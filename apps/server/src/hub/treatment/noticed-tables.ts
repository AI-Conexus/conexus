import type { CompanyId, NoticedTable } from '@conexus/hub-api'
import { LakeTableName, TreatmentModelId } from '@conexus/hub-api'
import type { ReadTx } from '../../platform/database.ts'
import type { TreatmentReads } from './models.ts'
import { markedAndTemplatesOf } from './models.ts'
import { treatmentModel } from './tables.ts'
import { modelNameOf } from './treat-task.ts'

/**
 * For each model of `names`, the table the screen opens (a Tratado one by its label, a Negócio one
 * by its id), if it still exists; one that left is absent. The bell's notices read it.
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
  for (const model of await tx
    .select({ id: treatmentModel.id, name: treatmentModel.name })
    .from(treatmentModel)) {
    const key = modelNameOf('gold', model.name)
    if (wanted.has(key))
      found.set(key, {
        layer: 'gold',
        name: LakeTableName.parse(model.name),
        id: TreatmentModelId.parse(model.id),
      })
  }
  return found
}
