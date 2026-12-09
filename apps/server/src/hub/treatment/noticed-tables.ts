import type { CompanyId, NoticedTable } from '@conexus/hub-api'
import { LakeTableName, TreatmentModelId } from '@conexus/hub-api'
import type { ReadTx } from '../../platform/database.ts'
import type { TreatmentReads } from './models.ts'
import { markedAndTemplatesOf } from './models.ts'
import { treatmentModel } from './tables.ts'
import type { ModelName } from './treat-task.ts'
import { modelNameOf } from './treat-task.ts'

/** The tables a bell notice names that still exist, by model name; one that left is absent. */
export type NoticedTables = (
  tx: ReadTx,
  companyId: CompanyId,
  names: readonly ModelName[],
) => Promise<ReadonlyMap<string, NoticedTable>>

/** For each of `names`, the table the screen opens (a Tratado one by its label, a Negócio one by its id), if it exists. */
export async function noticedTablesOf(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
  names: readonly ModelName[],
): Promise<ReadonlyMap<string, NoticedTable>> {
  const wanted = new Set<string>(names)
  const found = new Map<string, NoticedTable>()
  if (wanted.size === 0) return found
  const { templates } = await markedAndTemplatesOf(reads, tx, companyId)
  for (const { name, treated } of templates) {
    const key = modelNameOf('tratado', name)
    if (wanted.has(key)) found.set(key, { layer: 'tratado', name, label: treated.label })
  }
  for (const model of await tx
    .select({ id: treatmentModel.id, name: treatmentModel.name })
    .from(treatmentModel)) {
    const key = modelNameOf('negocio', model.name)
    if (wanted.has(key))
      found.set(key, {
        layer: 'negocio',
        name: LakeTableName.parse(model.name),
        id: TreatmentModelId.parse(model.id),
      })
  }
  return found
}
