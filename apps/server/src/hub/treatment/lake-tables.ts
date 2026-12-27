import type {
  CompanyId,
  ConnectionId,
  LakeTableName,
  LocalizedText,
  TableRef,
} from '@conexus/contracts'
import type { ReadTx } from '../../infra/database/database.ts'
import { portugueseOf } from '../../modules/connectors/index.ts'
import { businessModelsOf, readsIt, same } from './business-models.ts'
import { lastBuiltOf, lastModelRunsOf, lastRunOf, modelRunViewOf } from './model-runs.ts'
import type { TreatmentReads } from './models.ts'
import { markedAndTemplatesOf, treatedColumnsOf, treatmentLakeOf } from './models.ts'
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
 * each approved model. A move takes a table's runs to its new name (`table-move.ts`).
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
 * Every `silver` mold and `gold` model: what the catalog says of each, and what one table adds. A
 * model with no approved version is no table of the lake yet, and is there only for who reads the
 * treatments.
 */
async function tableFactsIn(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
  readsTreatments: boolean,
) {
  const { lakeId } = await treatmentLakeOf(reads, tx, companyId)
  const { templates } = await markedAndTemplatesOf(reads, tx, companyId)
  const business = await businessModelsOf(tx)
  const tables = [
    ...templates.map((template) => ({
      layer: 'silver' as const,
      name: template.silverName,
      label: template.treated.label,
      description: template.treated.description,
      template,
      created: template.created,
    })),
    ...business
      .filter(({ active }) => readsTreatments || active !== null)
      .map(({ name, description, created }) => ({
        layer: 'gold' as const,
        name,
        label: null,
        description,
        template: null,
        created,
      })),
  ]
  const names = tables.map(({ layer, name }) => modelNameOf(layer, name))
  const runs = await lastModelRunsOf(tx, lakeId, names)
  const built = await lastBuiltOf(tx, lakeId, names)
  return tables.map(({ template, created, ...table }) => {
    const model = modelNameOf(table.layer, table.name)
    const run = runs.find((each) => each.name === model)
    const last = run === undefined ? null : modelRunViewOf(run)
    const build = built.get(model)
    const row = {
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
      writtenAt: build?.builtAt?.toISOString() ?? null,
      connection: null,
      next: null,
    }
    return { row, template, more: { bytes: build?.bytes ?? null, created } }
  })
}

/** The tables of `tableFactsIn` as the catalog lists them: nothing of a treatment. */
export async function catalogTablesIn(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
  readsTreatments: boolean,
) {
  const tables = await tableFactsIn(reads, tx, companyId, readsTreatments)
  return tables.map(({ row }) => row)
}

/** One of those tables with its columns, size and creation; null when the layer has none so named. */
export async function catalogTableIn(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
  readsTreatments: boolean,
  layer: 'silver' | 'gold',
  name: LakeTableName,
) {
  const tables = await tableFactsIn(reads, tx, companyId, readsTreatments)
  const found = tables.find(({ row }) => row.layer === layer && row.name === name)
  if (found === undefined) return null
  const { lakeId } = await treatmentLakeOf(reads, tx, companyId)
  const last = await lastRunOf(tx, lakeId)
  const treating = last?.state === 'STARTING' || last?.state === 'RUNNING'
  const { template } = found
  const columns =
    template === null ? [] : ((await treatedColumnsOf(tx, [template])).get(template.id) ?? [])
  return { ...found.row, columns, ...found.more, treating }
}

/** Each business model, with `active` the version that last built its table; none if never built. */
async function builtModelsOf(reads: TreatmentReads, tx: ReadTx, companyId: CompanyId) {
  const { lakeId } = await treatmentLakeOf(reads, tx, companyId)
  const names = (await businessModelsOf(tx)).map(({ name }) => modelNameOf('gold', name))
  const built = await lastBuiltOf(tx, lakeId, names)
  const versions = [...built.values()].flatMap(({ versionId }) => versionId ?? [])
  return businessModelsOf(tx, versions)
}

/**
 * The name `source` had when the version that built the model's table was written: a move renames
 * a table and says so on the versions after it, which this undoes, newest first.
 */
function nameThen(model: Awaited<ReturnType<typeof builtModelsOf>>[number], source: TableRef) {
  const built = model.active?.number ?? 0
  return model.versions
    .filter(({ number }) => number > built)
    .reduce((ref, { renamed }) => (renamed && same(ref, renamed.to) ? renamed.from : ref), source)
}

/**
 * The lake tables, as `layer.name`, that hold what came from a connection: its copies in `bronze`,
 * the `silver` table each makes and every business table built from one of those, however far down.
 * A proposal, or an approved version no run has built yet, put nothing in a table.
 */
export async function tablesDerivedFrom(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
  connectionId: ConnectionId,
): Promise<readonly string[]> {
  const { marked, templates } = await markedAndTemplatesOf(reads, tx, companyId)
  const business = await builtModelsOf(reads, tx, companyId)
  const found: TableRef[] = [
    ...marked
      .filter((table) => table.connectionId === connectionId)
      .map((table) => ({ layer: 'bronze' as const, table: table.name })),
    ...templates
      .filter((table) => table.connectionId === connectionId)
      .map((table) => ({ layer: 'silver' as const, table: table.silverName })),
  ]
  const derived = new Set<string>()
  // `found` grows while it is walked: a business table may read another one.
  for (const source of found) {
    for (const model of business) {
      const { name, active } = model
      if (derived.has(name) || active === null || !readsIt(active, nameThen(model, source)))
        continue
      derived.add(model.name)
      found.push({ layer: 'gold', table: model.name })
    }
  }
  return found.map(({ layer, table }) => `${layer}.${table}`)
}
