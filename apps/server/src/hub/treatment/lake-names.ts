import type { CompanyId } from '@conexus/contracts'
import { LakeTableName, TreatmentModelId } from '@conexus/contracts'
import type { ReadTx } from '../../infra/database/database.ts'
import type { CopySource } from '../../modules/connectors/index.ts'
import { markedRowsOf } from '../copies/public.ts'
import { markedAndTemplatesOf } from './models.ts'
import { treatmentModel } from './tables.ts'

/** The names of the company's copied tables and models by id, which a grant of data names them by. */
export async function lakeNamesOf(tx: ReadTx) {
  const models = await tx
    .select({ id: treatmentModel.id, name: treatmentModel.name })
    .from(treatmentModel)
  return {
    tables: new Map(
      (await markedRowsOf(tx)).map(({ id, name, silverName }) => [
        id,
        { bronze: name, silver: silverName },
      ]),
    ),
    models: new Map(
      models.map(({ id, name }) => [TreatmentModelId.parse(id), LakeTableName.parse(name)]),
    ),
  }
}

/** The `silver` tables, the copied ones with a mold, and the `gold` ones, the company's models. */
export async function treatedNamesOf(source: CopySource, tx: ReadTx, companyId: CompanyId) {
  const { templates } = await markedAndTemplatesOf({ source }, tx, companyId)
  const models = await tx.select({ name: treatmentModel.name }).from(treatmentModel)
  return {
    silver: templates.map((table) => table.silverName),
    gold: models.map(({ name }) => LakeTableName.parse(name)),
  }
}
