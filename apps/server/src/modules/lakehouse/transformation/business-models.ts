import type { TableRef, TreatmentModelId, TreatTest } from '@conexus/contracts'
import { TreatmentModel, VersionView } from '@conexus/contracts'
import { asc, desc, getTableColumns } from 'drizzle-orm'
import type { ReadTx } from '../../../infra/database/database.ts'
import { Failure } from '../../../infra/failure.ts'
import { personNameColumn } from '../../../platform/identity/index.ts'
import { treatmentModel, treatmentVersion } from './schema.ts'
import { TreatmentVersionId } from './treat-task.ts'

const MODEL_COLUMNS = {
  ...getTableColumns(treatmentModel),
  createdByName: personNameColumn(treatmentModel.createdBy),
}
const VERSION_COLUMNS = {
  ...getTableColumns(treatmentVersion),
  proposedByName: personNameColumn(treatmentVersion.proposedBy),
  approvedByName: personNameColumn(treatmentVersion.approvedBy),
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

/** `active` is the highest approved version, or with `pinned` the version of those a run pinned. */
export async function businessModelsOf(tx: ReadTx, pinned?: readonly TreatmentVersionId[]) {
  const models = await tx
    .select(MODEL_COLUMNS)
    .from(treatmentModel)
    .orderBy(asc(treatmentModel.name))
  const rows = await tx
    .select(VERSION_COLUMNS)
    .from(treatmentVersion)
    .orderBy(desc(treatmentVersion.number))
  return models.map((model) => {
    const own = rows.filter((row) => row.modelId === model.id)
    const versions = own.map(versionViewOf)
    const [newest] = versions
    const active = own.find((row) =>
      pinned === undefined
        ? row.approvedAt !== null
        : pinned.includes(TreatmentVersionId.parse(row.id)),
    )
    return {
      ...TreatmentModel.pick({ id: true, name: true, description: true }).parse(model),
      created: {
        at: model.createdAt.toISOString(),
        by: model.createdByName === null ? null : { name: model.createdByName },
      },
      versions,
      active: active === undefined ? null : versionViewOf(active),
      activeId: active === undefined ? null : TreatmentVersionId.parse(active.id),
      proposal: newest !== undefined && newest.approvedAt === null ? newest : null,
    }
  })
}

export function same(a: TableRef, b: TableRef) {
  return a.layer === b.layer && a.table === b.table
}

export function readsIt(
  version: Readonly<{ inputs: readonly TableRef[]; tests: readonly TreatTest[] }>,
  ref: TableRef,
) {
  return (
    version.inputs.some((input) => same(input, ref)) ||
    version.tests.some((test) => test.kind === 'RELATIONSHIP' && same(test.to, ref))
  )
}

/** The models whose live versions, the active one and an open proposal, read the table. */
export function readersOf<
  Model extends Readonly<Record<'active' | 'proposal', VersionView | null>>,
>(models: readonly Model[], ref: TableRef) {
  return models.filter((model) =>
    [model.active, model.proposal].some((version) => version !== null && readsIt(version, ref)),
  )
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
