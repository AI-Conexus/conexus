import type {
  CompanyId,
  LakeTableName,
  TreatedTableRun,
  TreatedTables,
  TreatmentModelId,
  TreatTest,
} from '@conexus/hub-api'
import { TableRef, TreatmentModel, VersionView } from '@conexus/hub-api'
import { asc, desc, eq, getTableColumns } from 'drizzle-orm'
import type { LakeId } from '../../platform/aws.ts'
import type { CommandTx, ReadTx } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import type { CopySource } from '../connectors/public.ts'
import { treatedColumnType } from '../connectors/public.ts'
import { lakeOf, markedTablesOf } from '../copies/public.ts'
import { memberNameColumn } from '../identity/public.ts'
import {
  lastBuiltOf,
  lastModelRunsOf,
  lastRunOf,
  modelRunsOf,
  modelRunViewOf,
  treatedTableRunViewOf,
} from './model-runs.ts'
import { tableReadsOf } from './sql.ts'
import { treatmentModel, treatmentMovedTable, treatmentRun, treatmentVersion } from './tables.ts'
import { modelNameOf, TreatModel } from './treat-task.ts'
import { moldTestsOf, testViewsOf } from './treatment-tests.ts'

export type TreatmentReads = Readonly<{
  source: CopySource
  /** The recipes whose lakes have the treatment's areas (card F15). */
  treatable: ReadonlySet<string>
}>

const MODEL_COLUMNS = {
  ...getTableColumns(treatmentModel),
  createdByName: memberNameColumn(treatmentModel.companyId, treatmentModel.createdBy),
}
const VERSION_COLUMNS = {
  ...getTableColumns(treatmentVersion),
  proposedByName: memberNameColumn(treatmentVersion.companyId, treatmentVersion.proposedBy),
  approvedByName: memberNameColumn(treatmentVersion.companyId, treatmentVersion.approvedBy),
}

type VersionRow = typeof treatmentVersion.$inferSelect &
  Readonly<{ proposedByName: string | null; approvedByName: string | null }>

function versionViewOf(row: VersionRow): VersionView {
  return VersionView.parse({
    ...row,
    renamed: row.renamed ?? undefined,
    proposedBy: row.proposedByName,
    proposedAt: row.proposedAt.toISOString(),
    approvedBy: row.approvedByName,
    approvedAt: row.approvedAt?.toISOString() ?? null,
  })
}

export async function businessModelsOf(tx: ReadTx) {
  const all = await tx.select(MODEL_COLUMNS).from(treatmentModel).orderBy(asc(treatmentModel.name))
  const rows = await tx
    .select(VERSION_COLUMNS)
    .from(treatmentVersion)
    .orderBy(desc(treatmentVersion.number))
  return all.map(({ createdAt, createdByName: by, ...model }) => {
    const versions = rows.filter((row) => row.modelId === model.id).map(versionViewOf)
    const [newest] = versions
    return {
      ...TreatmentModel.pick({ id: true, name: true, description: true }).parse(model),
      created: { at: createdAt.toISOString(), by: by === null ? null : { name: by } },
      versions,
      active: versions.find((version) => version.approvedAt !== null) ?? null,
      proposal: newest !== undefined && newest.approvedAt === null ? newest : null,
    }
  })
}

export async function businessModelOf(tx: ReadTx, modelId: TreatmentModelId) {
  const model = (await businessModelsOf(tx)).find((each) => each.id === modelId)
  if (model === undefined) throw new Failure('NOT_FOUND', { details: { reason: 'MODEL' } })
  return model
}

export async function versionOf(tx: ReadTx, modelId: TreatmentModelId, number: number) {
  const model = await businessModelOf(tx, modelId)
  const version = model.versions.find((each) => each.number === number)
  if (version === undefined) throw new Failure('NOT_FOUND', { details: { reason: 'MODEL' } })
  return version
}

export async function markedAndTemplatesOf(
  reads: Pick<TreatmentReads, 'source'>,
  tx: ReadTx,
  companyId: CompanyId,
) {
  const marked = await markedTablesOf(tx)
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
  return (await markedTablesOf(tx))
    .filter((table) => !table.appliedToCurrent)
    .map((table) => TableRef.parse({ layer: 'bronze', table: table.name }))
}

export async function treatModelsOf(
  reads: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
): Promise<(TreatModel & Readonly<{ inputs: readonly TableRef[] }>)[]> {
  const { templates } = await markedAndTemplatesOf(reads, tx, companyId)
  const business = await businessModelsOf(tx)
  const defined = [
    ...templates.map((template) => ({
      layer: 'silver' as const,
      table: template.silverName,
      sql: template.treated.select(template.name),
      inputs: [TableRef.parse({ layer: 'bronze', table: template.name })],
      tests: moldTestsOf(templates, template),
    })),
    ...business.flatMap(({ name, active }) =>
      active === null
        ? []
        : [
            {
              ...{ layer: 'gold' as const, table: name, sql: active.sql },
              ...{ inputs: active.inputs, tests: active.tests },
            },
          ],
    ),
  ]
  const built = new Set(defined.map(({ layer, table }) => modelNameOf(layer, table)))
  return defined.map(({ inputs, ...model }) => ({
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
    const readBy = business
      .filter((model) =>
        model.active?.inputs.some((input) => input.layer === layer && input.table === name),
      )
      .map((model) => ({ layer: 'gold' as const, table: model.name }))
    const model = modelNameOf(layer, name)
    const run = runs.find((each) => each.name === model)
    const lastRun = run === undefined ? null : modelRunViewOf(run)
    const build = built.get(model)
    return {
      ...{ readBy, lastRun, tests: testViewsOf(tests.of, tests.origin, lastRun) },
      rows: build?.rows ?? null,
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
  return {
    lake: lake.state,
    lastRun: await lastRunOf(tx, lake.lakeId),
    tables: [
      ...templates.map((template) => {
        const { id, silverName: name, connectionId, columns, created, treated } = template
        return {
          layer: 'silver' as const,
          ...{ id, name, connectionId, created, label: treated.label },
          description: treated.description,
          columns: treated.columns.map(({ column, as, cast }) => {
            const copied = columns.find((each) => each.name === column)
            const description = copied === undefined ? null : treated.columnDescription(copied)
            return { name: as, type: treatedColumnType(cast, copied?.type ?? null), description }
          }),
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
  for (const table of [treatmentMovedTable, treatmentRun, treatmentModel])
    await tx.delete(table).where(eq(table.companyId, companyId))
}
