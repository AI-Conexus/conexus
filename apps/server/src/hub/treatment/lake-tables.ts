import type { CompanyId, LakeTableName, LocalizedText } from '@conexus/hub-api'
import type { ReadTx } from '../../platform/database.ts'
import { portugueseOf } from '../connectors/public.ts'
import { businessModelsOf } from './business-models.ts'
import { lastBuiltOf, lastModelRunsOf, modelRunViewOf } from './model-runs.ts'
import type { TreatmentReads } from './models.ts'
import { markedAndTemplatesOf, treatmentLakeOf } from './models.ts'
import { modelNameOf } from './treat-task.ts'

/** A table the treatment keeps in the lake, with when a run last built it under this name. */
export type TreatedTable = Readonly<{
  layer: 'silver' | 'gold'
  name: LakeTableName
  label: string
  /** Null for a business table: a person gave it one name. */
  localizedLabel: LocalizedText | null
  builtAt: Date | null
}>

/**
 * The `silver` table of each copied table that has a mold and has arrived, and the `gold` table of
 * each approved model. A table moved since its last run keeps no build under its new name until the
 * next run (runs are kept by model name), and is still listed: the move renamed it in the lake.
 */
export async function treatedTablesIn(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
): Promise<readonly TreatedTable[]> {
  const { lakeId } = await treatmentLakeOf(reads, tx, companyId)
  const { templates } = await markedAndTemplatesOf(reads, tx, companyId)
  const business = await businessModelsOf(tx)
  const tables = [
    ...templates
      .filter((table) => table.appliedToCurrent)
      .map(({ silverName: name, treated }) => ({
        layer: 'silver' as const,
        name,
        label: portugueseOf(treated.label),
        localizedLabel: treated.label,
      })),
    ...business
      .filter(({ active }) => active !== null)
      .map(({ name }) => ({ layer: 'gold' as const, name, label: name, localizedLabel: null })),
  ]
  const names = tables.map(({ layer, name }) => modelNameOf(layer, name))
  const built = await lastBuiltOf(tx, lakeId, names)
  return tables.map((table) => ({
    ...table,
    builtAt: built.get(modelNameOf(table.layer, table.name))?.builtAt ?? null,
  }))
}

/**
 * Every `silver` mold and `gold` model with what the catalog says of each: its rows, its description
 * and its freshness, and nothing of its treatment. A model with no approved version is no table of
 * the lake yet, and is listed only for who reads the treatments.
 */
export async function catalogTablesIn(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
  readsTreatments: boolean,
) {
  const { lakeId } = await treatmentLakeOf(reads, tx, companyId)
  const { templates } = await markedAndTemplatesOf(reads, tx, companyId)
  const business = await businessModelsOf(tx)
  const tables = [
    ...templates.map(({ silverName: name, treated }) => ({
      layer: 'silver' as const,
      name,
      label: treated.label,
      description: treated.description,
    })),
    ...business
      .filter(({ active }) => readsTreatments || active !== null)
      .map(({ name, description }) => ({
        layer: 'gold' as const,
        name,
        label: null,
        description,
      })),
  ]
  const names = tables.map(({ layer, name }) => modelNameOf(layer, name))
  const runs = await lastModelRunsOf(tx, lakeId, names)
  const built = await lastBuiltOf(tx, lakeId, names)
  return tables.map((table) => {
    const model = modelNameOf(table.layer, table.name)
    const run = runs.find((each) => each.name === model)
    const last = run === undefined ? null : modelRunViewOf(run)
    const build = built.get(model)
    return {
      ...table,
      rows: build?.rows ?? null,
      freshness:
        last === null
          ? ({ kind: 'NONE' } as const)
          : {
              kind: 'BUILD' as const,
              state: last.status,
              at: last.at,
              builtAt: build?.builtAt?.toISOString() ?? null,
            },
      connection: null,
      next: null,
    }
  })
}
