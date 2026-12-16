import type { TreatmentModelId } from '@conexus/hub-api'
import { TreatmentModel, VersionView } from '@conexus/hub-api'
import { asc, desc, getTableColumns } from 'drizzle-orm'
import type { ReadTx } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { personNameColumn } from '../identity/public.ts'
import { treatmentModel, treatmentVersion } from './tables.ts'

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

export async function businessModelsOf(tx: ReadTx) {
  const models = await tx
    .select(MODEL_COLUMNS)
    .from(treatmentModel)
    .orderBy(asc(treatmentModel.name))
  const rows = await tx
    .select(VERSION_COLUMNS)
    .from(treatmentVersion)
    .orderBy(desc(treatmentVersion.number))
  return models.map((model) => {
    const versions = rows.filter((row) => row.modelId === model.id).map(versionViewOf)
    const [newest] = versions
    return {
      ...TreatmentModel.pick({ id: true, name: true, description: true }).parse(model),
      created: {
        at: model.createdAt.toISOString(),
        by: model.createdByName === null ? null : { name: model.createdByName },
      },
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
