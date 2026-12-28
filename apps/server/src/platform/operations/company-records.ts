import type { Cnpj, CompanyRecord, Email, Person } from '@conexus/contracts'
import { CompanyId, CompanyRecordSummary, PAGE_SIZE } from '@conexus/contracts'
import { asc, count, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { CommandTx, Database, ReadTx, Scope } from '../../infra/database/database.ts'
import { transactionLock, violatedConstraint } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import { after, pageKey, pageOf } from '../../infra/http/pages.ts'
import type { IdentityPorts, OperatorProof } from '../identity/index.ts'
import type { ProjectPorts } from '../projects/index.ts'
import { companyRecord } from './schema.ts'

/**
 * What deleting a company asks of its apps (code C4, C8): the Central names the port, and `main.ts`
 * hands it the apps' own.
 */
export type CompanyAppRemoval = {
  removeCompanyWorkers(input: { scope: Scope; companyId: CompanyId }): Promise<void>
  deleteCompanyBlobs(tx: CommandTx, companyId: CompanyId): Promise<void>
}

/**
 * A company's resource outside this database, which deleting the company frees with no transaction
 * open (data D22, card L.13): the company's database in Neon, its lake in AWS.
 */
export type OutsideResource = {
  has(tx: ReadTx, input: { admitted: OperatorProof; companyId: CompanyId }): Promise<boolean>
  release(input: { admitted: OperatorProof; companyId: CompanyId }): Promise<'GONE' | 'PENDING'>
  /** Something of this kind can appear after the mark (a link admitted before it): asked again last. */
  mayAppear?: boolean
}

/** What deleting a company asks of the Builder (code C4): every conversation's thread and memory. */
export type CompanyConversationRelease = (scope: { companyId: CompanyId }) => Promise<void>

export type CompanyTreatmentRemoval = (tx: CommandTx, companyId: CompanyId) => Promise<void>

type Deps = {
  database: Database
  identity: IdentityPorts
  projects: ProjectPorts
  appRemoval: CompanyAppRemoval
  releaseConversations: CompanyConversationRelease
  deleteCompanyTreatments: CompanyTreatmentRemoval
  outside: readonly OutsideResource[]
}
type CompanyRecordData = { cnpj: Cnpj; legalName: string; name: string }

const CNPJ_KEY = 'client_cnpj_key'
const CompanyRecordRow = z.object({
  companyId: CompanyId,
  cnpj: CompanyRecordSummary.shape.cnpj,
  legalName: z.string().min(1),
  revision: z.number().int().nonnegative(),
  registeredAt: z.date(),
})

/** A second company with the same CNPJ is refused by the unique index, also between two at once. */
async function refusedIfCnpjTaken<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (violatedConstraint(error) === CNPJ_KEY) throw new Failure('CLIENT_EXISTS', { cause: error })
    throw error
  }
}

/** Each record with its company's name and state, which identity owns (code C8). */
async function companyRecordsOf(
  deps: Deps,
  tx: ReadTx,
  admitted: OperatorProof,
  rows: unknown[],
): Promise<CompanyRecord[]> {
  const parsed = rows.map((row) => CompanyRecordRow.parse(row))
  const companyIds = parsed.map((row) => row.companyId)
  const operated = await deps.identity.readOperatedCompanies(tx, { admitted, companyIds })
  return parsed.flatMap((row) => {
    const company = operated.get(row.companyId)
    if (company === undefined) return []
    const { registeredAt, ...kept } = row
    return [{ ...kept, ...company, registeredAt: registeredAt.toISOString() }]
  })
}

async function companyRecordOf(
  deps: Deps,
  tx: ReadTx,
  admitted: OperatorProof,
  companyId: CompanyId,
) {
  const rows = await tx.select().from(companyRecord).where(eq(companyRecord.companyId, companyId))
  const [found] = await companyRecordsOf(deps, tx, admitted, rows)
  if (found === undefined) throw new Failure('NOT_FOUND')
  return found
}

/** The Central's scope, for the person of the session; a company only where a command needs all of its rows. */
function operatorScope(person: Person, companyId: CompanyId | null) {
  return { kind: 'OPERATOR', personId: person.id, companyId } as const
}

type Registration = CompanyRecordData & { person: Person; ownerEmail: Email; attemptKey: string }

/**
 * Registers a company: the record of it, and through identity the company with no member and the first
 * owner's invitation, in one transaction. The key is the attempt's (code C37).
 */
function register(deps: Deps, input: Registration) {
  const { identity } = deps
  return identity.libraryCommand(operatorScope(input.person, null), async (tx) => {
    const { attemptKey: key } = input
    // Two registrations with one key at once: the second waits here and finds the first's.
    await transactionLock(tx, `conexus.client:${key}`)
    const personId = input.person.id
    const admitted = await identity.admitOperator({ tx, personId, action: 'registerClient' })
    const [same] = await tx.select().from(companyRecord).where(eq(companyRecord.attemptKey, key))
    if (same !== undefined) {
      // The replay is compared with the company as it is now: after a correction, the first body
      // is another request, 409 (code C37).
      if (same.cnpj !== input.cnpj || same.legalName !== input.legalName) {
        throw new Failure('IDEMPOTENCY_CONFLICT')
      }
    }
    const registered = await identity.registerCompany(tx, {
      admitted,
      name: input.name,
      ownerEmail: input.ownerEmail,
      attemptKey: key,
    })
    const companyId = registered.company.id
    if (same === undefined) {
      // The key of a company with no record here: never one this command made.
      if (!registered.created) throw new Failure('IDEMPOTENCY_CONFLICT')
      await insertCompanyRecord(tx, { ...input, companyId, key })
    }
    return {
      admitted,
      record: await companyRecordOf(deps, tx, admitted, companyId),
      company: registered.company,
      mail: registered.mail,
      created: same === undefined,
    }
  })
}

async function insertCompanyRecord(
  tx: CommandTx,
  row: CompanyRecordData & { companyId: CompanyId; key: string },
) {
  await refusedIfCnpjTaken(() =>
    tx.insert(companyRecord).values({
      companyId: row.companyId,
      cnpj: row.cnpj,
      legalName: row.legalName,
      attemptKey: row.key,
      registeredAt: sql`statement_timestamp()`,
    }),
  )
}

type Correction = CompanyRecordData & { person: Person; companyId: CompanyId; revision: number }

/** Corrects a company still awaiting its administrator, at the revision it read (code C38). */
function correct(deps: Deps, input: Correction) {
  const { identity } = deps
  return identity.libraryCommand(operatorScope(input.person, input.companyId), async (tx) => {
    // The company's lock before the operator's row and the company's, the order the owner's
    // invitation and its accept keep: the other order deadlocked them (step 5, criterion 11).
    await identity.lockCompany(tx, input.companyId)
    const personId = input.person.id
    const admitted = await identity.admitOperator({ tx, personId, action: 'correctClient' })
    const [row] = await tx
      .select({ revision: companyRecord.revision })
      .from(companyRecord)
      .where(eq(companyRecord.companyId, input.companyId))
      .for('update')
    if (row === undefined) throw new Failure('NOT_FOUND')
    if (row.revision !== input.revision) throw new Failure('CLIENT_STALE')
    const { companyId, name } = input
    const renamed = await identity.renameCompany(tx, { admitted, companyId, name })
    if (!renamed.ok) throw new Failure('CLIENT_ACTIVE')
    await refusedIfCnpjTaken(() =>
      tx
        .update(companyRecord)
        .set({
          cnpj: input.cnpj,
          legalName: input.legalName,
          revision: sql`${companyRecord.revision} + 1`,
        })
        .where(eq(companyRecord.companyId, companyId)),
    )
    return companyRecordOf(deps, tx, admitted, companyId)
  })
}

type Deletion = { person: Person; companyId: CompanyId; name: string; revision: number }

/**
 * The company at the revision and name the operator confirmed (code C38), its row held until commit.
 * Only the revision and the company's name are read (issue 73): the locks come in a correction's
 * order, and a deleted or unknown company is the same 404.
 */
async function confirmed(deps: Deps, tx: CommandTx, admitted: OperatorProof, input: Deletion) {
  const [row] = await tx
    .select({ revision: companyRecord.revision })
    .from(companyRecord)
    .where(eq(companyRecord.companyId, input.companyId))
    .for('update')
  if (row === undefined) throw new Failure('NOT_FOUND')
  if (row.revision !== input.revision) throw new Failure('CLIENT_STALE')
  const { companyId } = input
  if ((await deps.identity.companyNameOf(tx, { admitted, companyId })) !== input.name) {
    throw new Failure('CLIENT_NAME_MISMATCH')
  }
}

async function removeRows(deps: Deps, tx: CommandTx, admitted: OperatorProof, input: Deletion) {
  await deps.deleteCompanyTreatments(tx, input.companyId)
  await tx.delete(companyRecord).where(eq(companyRecord.companyId, input.companyId))
  await deps.identity.deleteCompany(tx, { admitted, companyId: input.companyId })
}

/** Whether any of the company's resources outside this database is there to free. */
async function hasOutside(
  deps: Deps,
  tx: ReadTx,
  input: { admitted: OperatorProof; companyId: CompanyId },
) {
  for (const resource of deps.outside) if (await resource.has(tx, input)) return true
  return false
}

/**
 * Deletes a company in phases, because its database and its lake are outside this one (data D22).
 * Without either it is one transaction: the record, then through identity the company, members and
 * invitations; its people stay. With one, the first transaction marks the company, which ends every
 * person's admission and every link; its apps' Workers and its conversations go, and each resource
 * outside is asked to leave with no transaction open; the last transaction removes Projects, their
 * apps, database row, record and company. A failure after the mark, or a resource still leaving,
 * leaves the company `DELETING`, and the same request with the same body resumes it.
 */
async function remove(deps: Deps, input: Deletion): Promise<void> {
  const { identity, projects } = deps
  const { companyId } = input
  const scope = operatorScope(input.person, companyId)
  const personId = input.person.id
  const first = await identity.libraryCommand(scope, async (tx) => {
    await identity.lockCompany(tx, companyId)
    const admitted = await identity.admitOperator({ tx, personId, action: 'deleteClient' })
    await confirmed(deps, tx, admitted, input)
    await identity.holdCompanyRows(tx, companyId)
    if (!(await hasOutside(deps, tx, { admitted, companyId }))) {
      await removeRows(deps, tx, admitted, input)
      return undefined
    }
    await identity.markCompanyDeleting(tx, { admitted, companyId })
    return admitted
  })
  if (first === undefined) return
  await deps.appRemoval.removeCompanyWorkers({ scope, companyId })
  await deps.releaseConversations({ companyId }).catch((cause: unknown) => {
    throw new Failure('CLIENT_DELETION_PENDING', { details: { reason: 'CONVERSATIONS' }, cause })
  })
  const left: ('GONE' | 'PENDING')[] = []
  for (const resource of deps.outside)
    left.push(await resource.release({ admitted: first, companyId }))
  if (left.includes('PENDING')) throw new Failure('CLIENT_DELETION_PENDING')
  await identity.libraryCommand(scope, async (tx) => {
    await identity.lockCompany(tx, companyId)
    const admitted = await identity.admitOperator({ tx, personId, action: 'deleteClient' })
    await confirmed(deps, tx, admitted, input)
    // The company's lock does not stop a link that was admitted before the mark, so what it made
    // since the release is found here and the same request removes it.
    await identity.holdCompanyRows(tx, companyId)
    for (const resource of deps.outside)
      if (resource.mayAppear === true && (await resource.has(tx, { admitted, companyId })))
        throw new Failure('CLIENT_DELETION_PENDING')
    await projects.deleteCompanyProjects(tx, { admitted, companyId })
    await deps.appRemoval.deleteCompanyBlobs(tx, companyId)
    await removeRows(deps, tx, admitted, input)
  })
}

/** The companies in the order they were registered, 50 a page (code C44). */
function list(deps: Deps, person: Person, page: string | undefined) {
  return deps.database.read(operatorScope(person, null), async (tx) => {
    const personId = person.id
    const admitted = await deps.identity.admitOperator({ tx, personId, action: 'operateClients' })
    const key = pageKey(page, CompanyId)
    const rows = await tx
      .select()
      .from(companyRecord)
      .where(
        after(sql`(${companyRecord.registeredAt}, ${companyRecord.companyId})`, key, (id) =>
          tx
            .select({
              registeredAt: companyRecord.registeredAt,
              companyId: companyRecord.companyId,
            })
            .from(companyRecord)
            .where(eq(companyRecord.companyId, id)),
        ),
      )
      .orderBy(asc(companyRecord.registeredAt), asc(companyRecord.companyId))
      .limit(PAGE_SIZE + 1)
    const [counted] = await tx.select({ total: count() }).from(companyRecord)
    const listed = pageOf(rows, (row) => row.companyId)
    const companyRecords = await companyRecordsOf(deps, tx, admitted, listed.rows)
    // The answer's schema keeps a summary's fields only, at the exit (code C27, C31).
    return { clients: companyRecords, total: counted?.total ?? 0, next: listed.next }
  })
}

function get(deps: Deps, person: Person, companyId: CompanyId) {
  return deps.database.read(operatorScope(person, null), async (tx) => {
    const personId = person.id
    const admitted = await deps.identity.admitOperator({ tx, personId, action: 'operateClients' })
    return companyRecordOf(deps, tx, admitted, companyId)
  })
}

export function createCompanyRecords(deps: Deps) {
  return Object.freeze({
    register: (input: Registration) => register(deps, input),
    correct: (input: Correction) => correct(deps, input),
    remove: (input: Deletion) => remove(deps, input),
    list: (person: Person, page: string | undefined) => list(deps, person, page),
    get: (person: Person, companyId: CompanyId) => get(deps, person, companyId),
  })
}

export type CompanyRecords = ReturnType<typeof createCompanyRecords>
