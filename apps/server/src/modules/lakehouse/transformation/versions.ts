import { createHash, randomUUID } from 'node:crypto'
import type {
  CompanyId,
  LakeTableName,
  PersonId,
  ProposeTreatment,
  ProposeTreatmentVersion,
  TableRef,
  TreatTest,
} from '@conexus/contracts'
import { TreatmentModelId } from '@conexus/contracts'
import { and, eq, sql } from 'drizzle-orm'
import type { CommandTx, Database, ReadTx } from '../../../infra/database/database.ts'
import { transactionLock, violatedConstraint } from '../../../infra/database/database.ts'
import type { OnlyAt, Open } from '../../../infra/edit/edit.ts'
import { Failure } from '../../../infra/failure.ts'
import type { IdentityPorts } from '../../../platform/identity/index.ts'
import { businessModelOf, versionOf } from './business-models.ts'
import type { TreatmentReads } from './models.ts'
import { checkInputs, treatmentLakeOf } from './models.ts'
import { treatmentModel, treatmentVersion } from './schema.ts'
import { readModelSql } from './sql.ts'
import { checkTests } from './version-tests.ts'

export type VersionDeps = TreatmentReads & Readonly<{ database: Database; identity: IdentityPorts }>

export type Asked = Readonly<{ person: PersonId; companyId: CompanyId }>
export type OfModel = Asked & Readonly<{ modelId: TreatmentModelId }>

export function whoOf(at: Asked) {
  return { personId: at.person, companyId: at.companyId }
}

export function lockCompanyProposals(tx: CommandTx, companyId: CompanyId) {
  return transactionLock(tx, `conexus.treatment-proposal:${companyId}`)
}

async function refusedIfTaken<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    const taken = violatedConstraint(error)
    if (taken === 'treatment_model_name_key')
      throw new Failure('TREATMENT_NAME_TAKEN', { cause: error })
    if (taken === 'treatment_version_number_key') throw new Failure('WRITE_STALE', { cause: error })
    throw error
  }
}

type Proposal = Pick<ProposeTreatment, 'sql' | 'tests'> & Readonly<{ name: LakeTableName }>

/** `tests` joins the hash only when there are some, so a version with none keeps the hash it always had. */
export function hashOf(sql: string, inputs: readonly TableRef[], tests: readonly TreatTest[]) {
  const hashed = tests.length === 0 ? { sql, inputs } : { sql, inputs, tests }
  return createHash('sha256').update(JSON.stringify(hashed)).digest('hex')
}

async function checkedProposal(deps: VersionDeps, tx: ReadTx, at: Asked, body: Proposal) {
  const lake = await treatmentLakeOf(deps, tx, at.companyId)
  if (lake.state !== 'CURRENT') throw new Failure('LAKE_NOT_READY')
  const read = readModelSql(body.sql)
  if (read.kind === 'REFUSED') throw new Failure(read.code, { named: read.detail })
  const { sql, inputs } = read
  const tests = await checkTests(deps, tx, { companyId: at.companyId, name: body.name }, body.tests)
  return { sql, inputs, tests, hash: hashOf(sql, inputs, tests) }
}

async function insertVersion(
  tx: CommandTx,
  at: OfModel,
  number: number,
  read: Awaited<ReturnType<typeof checkedProposal>>,
) {
  await tx.insert(treatmentVersion).values({
    ...{ id: randomUUID(), modelId: at.modelId, companyId: at.companyId, number, ...read },
    proposedBy: at.person,
    proposedAt: sql`now()`,
  })
  return versionOf(tx, at.modelId, number)
}

export function createModel(deps: VersionDeps, at: Asked, body: ProposeTreatment) {
  return refusedIfTaken(() =>
    deps.identity.commandAs(whoOf(at), 'proposeTreatment', async (tx) => {
      await lockCompanyProposals(tx, at.companyId)
      const read = await checkedProposal(deps, tx, at, body)
      const { name, description } = body
      const id = TreatmentModelId.parse(randomUUID())
      await tx.insert(treatmentModel).values({
        ...{ id, companyId: at.companyId, name, description },
        createdBy: at.person,
        createdAt: sql`now()`,
      })
      await checkInputs(deps, tx, at.companyId, { name, inputs: read.inputs })
      const version = await insertVersion(tx, { ...at, modelId: id }, 1, read)
      return { id, name, description, version }
    }),
  )
}

export function addVersion(
  deps: VersionDeps,
  at: OfModel,
  body: Omit<ProposeTreatmentVersion, 'basedOn'>,
  seen: OnlyAt<unknown>,
) {
  const open: Open = (work) => deps.identity.commandAs(whoOf(at), 'proposeTreatment', work)
  return refusedIfTaken(() =>
    seen.commit(open, {
      lock: (tx) => lockCompanyProposals(tx, at.companyId),
      current: async (tx) => (await businessModelOf(tx, at.modelId)).versions[0]?.number,
      already: async () => undefined,
      write: async (tx) => {
        const model = await businessModelOf(tx, at.modelId)
        const read = await checkedProposal(deps, tx, at, { ...body, name: model.name })
        await checkInputs(deps, tx, at.companyId, { name: model.name, inputs: read.inputs })
        const number = Math.max(0, ...model.versions.map((version) => version.number)) + 1
        await tx
          .update(treatmentModel)
          .set({ description: body.description })
          .where(eq(treatmentModel.id, model.id))
        return insertVersion(tx, at, number, read)
      },
    }),
  )
}

export function approveVersion(
  deps: VersionDeps,
  at: OfModel,
  number: number,
  seen: OnlyAt<unknown>,
) {
  const open: Open = (work) => deps.identity.commandAs(whoOf(at), 'approveTreatment', work)
  return seen.commit(open, {
    lock: (tx) => lockCompanyProposals(tx, at.companyId),
    // The hash of the version the address names, while that version is the proposal.
    current: async (tx) => {
      const { proposal } = await businessModelOf(tx, at.modelId)
      return proposal?.number === number ? proposal.hash : undefined
    },
    already: async () => undefined,
    write: async (tx) => {
      await tx
        .update(treatmentVersion)
        .set({ approvedBy: at.person, approvedAt: sql`now()` })
        .where(and(eq(treatmentVersion.modelId, at.modelId), eq(treatmentVersion.number, number)))
      return versionOf(tx, at.modelId, number)
    },
  })
}
