import type { CompanyId, LakeTableId, LakeTableName, TreatmentModelId } from '@conexus/hub-api'
import type { ReadTx } from '../../platform/database.ts'
import { lastBuiltOf } from './model-runs.ts'
import type { TreatmentReads } from './models.ts'
import { businessModelsOf, markedAndTemplatesOf, treatmentLakeOf } from './models.ts'
import { modelNameOf } from './treat-task.ts'

/** A table the treatment has put in the lake: a treated copy of a copied table, or a business model's table. */
export type BuiltTable = Readonly<{ builtAt: Date; label: string }> &
  Readonly<
    | { layer: 'tratado'; name: LakeTableName; copied: LakeTableId }
    | { layer: 'negocio'; name: LakeTableName; model: TreatmentModelId }
  >

/**
 * The tables of `tratado` and `negocio` that a round has built in the company's current lake, with
 * when the last built one ended. A table no round has built is not in the lake, so it is not listed.
 */
export async function builtTablesOf(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
): Promise<readonly BuiltTable[]> {
  const { lakeId } = await treatmentLakeOf(reads, tx, companyId)
  const { templates } = await markedAndTemplatesOf(reads, tx, companyId)
  const business = await businessModelsOf(tx)
  const names = [
    ...templates.map(({ name }) => modelNameOf('tratado', name)),
    ...business.map(({ name }) => modelNameOf('negocio', name)),
  ]
  const built = await lastBuiltOf(tx, lakeId, names)
  return [
    ...templates.flatMap((table) => {
      const builtAt = built.get(modelNameOf('tratado', table.name))
      if (builtAt === undefined) return []
      const { name, id: copied } = table
      return [{ layer: 'tratado' as const, name, copied, builtAt, label: table.treated.label }]
    }),
    ...business.flatMap(({ id, name }) => {
      const builtAt = built.get(modelNameOf('negocio', name))
      if (builtAt === undefined) return []
      return [{ layer: 'negocio' as const, name, model: id, builtAt, label: name }]
    }),
  ]
}
