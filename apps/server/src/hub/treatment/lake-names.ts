import { LakeTableName, TreatmentModelId } from '@conexus/hub-api'
import type { ReadTx } from '../../platform/database.ts'
import { markedTablesOf } from '../copies/public.ts'
import { treatmentModel } from './tables.ts'

/** The names of the company's copied tables and models by id, which a grant of data names them by. */
export async function lakeNamesOf(tx: ReadTx) {
  const models = await tx
    .select({ id: treatmentModel.id, name: treatmentModel.name })
    .from(treatmentModel)
  return {
    tables: new Map((await markedTablesOf(tx)).map(({ id, name }) => [id, name])),
    models: new Map(
      models.map(({ id, name }) => [TreatmentModelId.parse(id), LakeTableName.parse(name)]),
    ),
  }
}
