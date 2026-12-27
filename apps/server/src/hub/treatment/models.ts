import type {
  CompanyId,
  LakeTableName,
  TreatedTableRun,
  TreatedTables,
  TreatTest,
} from '@conexus/contracts'
import { TableRef } from '@conexus/contracts'
import { eq } from 'drizzle-orm'
import type { LakeId } from '../../infra/aws/aws.ts'
import type { CommandTx, ReadTx } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import type { CopySource } from '../../modules/connectors/index.ts'
import { treatedColumnType } from '../../modules/connectors/index.ts'
import { lakeOf, markedColumnsOf, markedRowsOf } from '../copies/public.ts'
import { businessModelsOf, readersOf } from './business-models.ts'
import {
  lastBuiltOf,
  lastModelRunsOf,
  lastRunOf,
  modelRunsOf,
  modelRunViewOf,
  treatedTableRunViewOf,
} from './model-runs.ts'
import { tableReadsOf } from './sql.ts'
import { treatmentModel, treatmentMovedTable, treatmentRun, treatmentTableMove } from './tables.ts'
import type { TreatmentVersionId } from './treat-task.ts'
import { modelNameOf, TreatModel } from './treat-task.ts'
import { moldTestsOf, testViewsOf } from './treatment-tests.ts'

export type TreatmentReads = Readonly<{
  source: CopySource
  /** The recipes whose lakes have the treatment's areas (card F15). */
  treatable: ReadonlySet<string>
}>

export async function markedAndTemplatesOf(
  reads: Pick<TreatmentReads, 'source'>,
  tx: ReadTx,
  companyId: CompanyId,
) {
  const marked = await markedRowsOf(tx)
  const treatedOf = await reads.source.treatedLookup(tx, companyId)
  const templates = marked
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .flatMap((table) => {
      const treated = treatedOf(table)
      return treated === null ? [] : [{ ...table, treated }]
    })
  return { marked, templates }
}

function refOf(layer: TableRef['layer'], table: LakeTableName) {
  return `${layer}.${table}`
}

export async function tablesAwaitingFirstCopy(tx: ReadTx): Promise<TableRef[]> {
  return (await markedRowsOf(tx))
    .filter((table) => !table.appliedToCurrent)
    .map((table) => TableRef.parse({ layer: 'bronze', table: table.name }))
}

export async function treatModelsOf(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
  pinned?: readonly TreatmentVersionId[],
): Promise<
  (TreatModel & Readonly<{ inputs: readonly TableRef[]; versionId: TreatmentVersionId | null }>)[]
> {
  const { templates } = await markedAndTemplatesOf(reads, tx, companyId)
  const business = await businessModelsOf(tx, pinned)
  const defined = [
    ...templates.map((template) => ({
      layer: 'silver' as const,
      table: template.silverName,
      sql: template.treated.select(template.name),
      inputs: [TableRef.parse({ layer: 'bronze', table: template.name })],
      tests: moldTestsOf(templates, template),
      versionId: null,
    })),
    ...business.flatMap(({ name, active, activeId }) =>
      active === null
        ? []
        : [
            {
              ...{ layer: 'gold' as const, table: name, sql: active.sql },
              ...{ inputs: active.inputs, tests: active.tests, versionId: activeId },
            },
          ],
    ),
  ]
  const built = new Set(defined.map(({ layer, table }) => modelNameOf(layer, table)))
  return defined.map(({ inputs, versionId, ...model }) => ({
    ...TreatModel.parse({
      ...model,
      name: modelNameOf(model.layer, model.table),
      after: inputs
        .map(({ layer, table }) => modelNameOf(layer, table))
        .filter((name) => built.has(name)),
      reads: tableReadsOf(model.sql)
        .map(({ layer, table, start, end }) => ({ start, end, model: modelNameOf(layer, table) }))
        .filter(({ model: read }) => built.has(read)),
    }),
    inputs,
    versionId,
  }))
}

function readsItself(name: LakeTableName, reads: ReadonlyMap<string, readonly TableRef[]>) {
  const seen = new Set<string>()
  const next = [...(reads.get(name) ?? [])]
  for (let input = next.pop(); input !== undefined; input = next.pop()) {
    if (input.layer !== 'gold') continue
    if (input.table === name) return true
    if (seen.has(input.table)) continue
    seen.add(input.table)
    next.push(...(reads.get(input.table) ?? []))
  }
  return false
}

/** The tables a proposal may read or relate to: the copied ones, the molds, the treatments and the one being proposed. */
export async function knownTablesOf(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
  proposed: LakeTableName,
) {
  const { marked, templates } = await markedAndTemplatesOf(reads, tx, companyId)
  const business = await businessModelsOf(tx)
  const known = new Set([
    ...marked.map((table) => refOf('bronze', table.name)),
    ...templates.map((table) => refOf('silver', table.silverName)),
    ...business.map((model) => refOf('gold', model.name)),
    refOf('gold', proposed),
  ])
  return (ref: TableRef) => known.has(refOf(ref.layer, ref.table))
}

export function refusedUnknown(ref: TableRef): never {
  throw new Failure('TREATMENT_INPUT_UNKNOWN', { named: { table: refOf(ref.layer, ref.table) } })
}

export async function checkInputs(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
  { name, inputs }: Readonly<{ name: LakeTableName; inputs: readonly TableRef[] }>,
): Promise<void> {
  const knows = await knownTablesOf(reads, tx, companyId, name)
  const unknown = inputs.find((input) => !knows(input))
  if (unknown !== undefined) refusedUnknown(unknown)
  const business = await businessModelsOf(tx)
  const graph = new Map(
    business.map((model) => {
      const versions = [model.active, model.proposal]
      return [model.name, versions.flatMap((version) => version?.inputs ?? [])]
    }),
  )
  graph.set(name, [...(graph.get(name) ?? []), ...inputs])
  if (readsItself(name, graph)) {
    const table = refOf('gold', name)
    throw new Failure('TREATMENT_INPUT_CYCLE', { named: { table } })
  }
}

export async function treatmentLakeOf(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
): Promise<Readonly<{ state: TreatedTables['lake']; lakeId: LakeId | null }>> {
  const lake = await lakeOf(tx, companyId)
  if (lake === null) return { state: 'NONE', lakeId: null }
  if (!reads.treatable.has(lake.template)) return { state: 'OUTDATED', lakeId: lake.lakeId }
  return { state: lake.ready ? 'CURRENT' : 'NONE', lakeId: lake.lakeId }
}

type Template = Awaited<ReturnType<typeof markedAndTemplatesOf>>['templates'][number]

/**
 * Each `silver` table's columns as its mold declares them, by the table's id; a kept column takes its
 * copied type. Of the copy's columns, only the ones the molds take are read from the database.
 */
export async function treatedColumnsOf(tx: ReadTx, templates: readonly Template[]) {
  const wanted = new Map(
    templates.map(({ id, treated }) => [id, treated.columns.map(({ column }) => column)]),
  )
  const stored = await markedColumnsOf(tx, wanted)
  return new Map(
    templates.map(({ id, treated }) => [
      id,
      treated.columns.map(({ column, as, cast }) => {
        const copied = stored.get(id)?.find((each) => each.name === column)
        return {
          name: as,
          type: treatedColumnType(cast, copied?.type ?? null),
          description: copied === undefined ? null : treated.columnDescription(copied),
        }
      }),
    ]),
  )
}

/** What a table shows of its runs: who reads it, its last run, its tests with their last results, and when it last built. */
async function standingOf(
  tx: ReadTx,
  lakeId: LakeId | null,
  business: Awaited<ReturnType<typeof businessModelsOf>>,
  names: readonly string[],
) {
  const runs = await lastModelRunsOf(tx, lakeId, names)
  const built = await lastBuiltOf(tx, lakeId, names)
  return (
    layer: 'silver' | 'gold',
    name: LakeTableName,
    tests: Readonly<{ of: readonly TreatTest[]; origin: 'MOLD' | 'VERSION' }>,
  ) => {
    const readBy = readersOf(business, { layer, table: name }).map((model) => ({
      layer: 'gold' as const,
      table: model.name,
    }))
    const model = modelNameOf(layer, name)
    const run = runs.find((each) => each.name === model)
    const lastRun = run === undefined ? null : modelRunViewOf(run)
    const build = built.get(model)
    return {
      ...{ readBy, lastRun, tests: testViewsOf(tests.of, tests.origin, lastRun) },
      ...{ rows: build?.rows ?? null, bytes: build?.bytes ?? null },
      lastBuiltAt: lastRun?.status === 'HELD' ? (build?.builtAt?.toISOString() ?? null) : null,
    }
  }
}

export async function treatedTablesOf(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
): Promise<TreatedTables> {
  const lake = await treatmentLakeOf(reads, tx, companyId)
  const { templates } = await markedAndTemplatesOf(reads, tx, companyId)
  const business = await businessModelsOf(tx)
  const names = [
    ...templates.map((table) => modelNameOf('silver', table.silverName)),
    ...business.map((model) => modelNameOf('gold', model.name)),
  ]
  const standing = await standingOf(tx, lake.lakeId, business, names)
  const columns = await treatedColumnsOf(tx, templates)
  return {
    lake: lake.state,
    lastRun: await lastRunOf(tx, lake.lakeId),
    tables: [
      ...templates.map((template) => {
        const { id, silverName: name, connectionId, created, treated } = template
        return {
          layer: 'silver' as const,
          id,
          name,
          connectionId,
          created,
          label: treated.label,
          description: treated.description,
          columns: columns.get(id) ?? [],
          ...standing('silver', name, { of: moldTestsOf(templates, template), origin: 'MOLD' }),
        }
      }),
      ...business.map(({ id, name, description, created, active, proposal }) => ({
        layer: 'gold' as const,
        ...{ id, name, description, created, active, proposal },
        ...standing('gold', name, { of: active?.tests ?? [], origin: 'VERSION' }),
      })),
    ],
  }
}

export async function treatedTableRunsOf(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
  { layer, table }: Readonly<{ layer: 'silver' | 'gold'; table: LakeTableName }>,
): Promise<TreatedTableRun[]> {
  const exists =
    layer === 'silver'
      ? (await markedAndTemplatesOf(reads, tx, companyId)).templates.some(
          ({ silverName }) => silverName === table,
        )
      : (await businessModelsOf(tx)).some(({ name }) => name === table)
  if (!exists) throw new Failure('NOT_FOUND', { details: { reason: 'TABLE' } })

  const { lakeId } = await treatmentLakeOf(reads, tx, companyId)
  return (await modelRunsOf(tx, lakeId, modelNameOf(layer, table))).map(treatedTableRunViewOf)
}

export async function deleteCompanyTreatments(tx: CommandTx, companyId: CompanyId): Promise<void> {
  await tx.delete(treatmentTableMove).where(eq(treatmentTableMove.companyId, companyId))
  await tx.delete(treatmentMovedTable).where(eq(treatmentMovedTable.companyId, companyId))
  await tx.delete(treatmentRun).where(eq(treatmentRun.companyId, companyId))
  await tx.delete(treatmentModel).where(eq(treatmentModel.companyId, companyId))
}
