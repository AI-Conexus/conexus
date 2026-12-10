import { LakeTableName, TreatmentModelId } from '@conexus/hub-api'
import type { ReadTx } from '../../platform/database.ts'
import { treatmentModel } from './tables.ts'

/** Each business model's id and its table's name in `negocio`, for the lake's marks (access). */
export async function modelNamesOf(tx: ReadTx) {
  const rows = await tx
    .select({ id: treatmentModel.id, name: treatmentModel.name })
    .from(treatmentModel)
  return rows.map(({ id, name }) => ({
    id: TreatmentModelId.parse(id),
    name: LakeTableName.parse(name),
  }))
}
