import { randomBytes } from 'node:crypto'
import type {
  CompanyId,
  HostLabel,
  Person,
  PersonId,
  Project,
  ProjectAddressName,
  ProjectName,
} from '@conexus/contracts'
import { hostLabelOf, PAGE_SIZE, ProjectId } from '@conexus/contracts'
import { and, asc, eq, ilike, isNull, sql } from 'drizzle-orm'
import type { AppsDomain } from '../../infra/config/config.ts'
import type { CommandTx, Database, ReadTx } from '../../infra/database/database.ts'
import {
  databaseFailure,
  memberScope,
  transactionLock,
  violatedConstraint,
} from '../../infra/database/database.ts'
import type { FailureLog } from '../../infra/failure.ts'
import { Failure, logFailure } from '../../infra/failure.ts'
import { after, pageKey, pageOf } from '../../infra/http/pages.ts'
import type { NeonProjects } from '../../infra/neon/neon.ts'
import type { Door, IdentityPorts, MemberProof } from '../../platform/identity/index.ts'
import { claimDatabase, markReady, prepareDatabase, releaseClaim } from './company-database.ts'
import { liveProjectOf, projectAccess } from './hosts.ts'
import { finishMarkedProject, ofProject } from './marked.ts'
import type { AppRemoval, AppVersionsOf, ProjectConversationRelease } from './ports.ts'
import { ProjectRow, rightsOf, summaryOf, versionsOf, viewOf } from './project-view.ts'
import { companyDatabase, project, projectMember } from './tables.ts'

type Deps = {
  database: Database
  identity: IdentityPorts
  appRemoval: AppRemoval
  appVersionsOf: AppVersionsOf
  releaseConversations: ProjectConversationRelease
  neon: NeonProjects
  log: FailureLog
  appsDomain: AppsDomain
}

const NAME_KEY = 'project_company_name_key'
const ADDRESS_KEY = 'project_host_label_key'

const columns = {
  id: project.id,
  name: project.name,
  createdAt: project.createdAt,
  hostLabel: project.hostLabel,
}

/**
 * The address a new Project is born with, its name and the company's nickname (decision 0024), and
 * the nickname, which also names the company's Neon project (0048).
 */
async function hostLabelFor(deps: Deps, tx: CommandTx, input: Creation) {
  const nickname = await deps.identity.companyNicknameOf(tx, input.companyId)
  if (nickname === null) throw new Failure('COMPANY_SETUP_PENDING')
  const hostLabel = hostLabelOf({ name: input.name, nickname })
  if (hostLabel === undefined) throw new Failure('PROJECT_NAME_NO_ADDRESS')
  return { hostLabel, nickname }
}

/**
 * A name or an address the company already holds is refused by its unique index, also between two
 * at once: "Ação" after "Acao" is another name with the same address. Who creates it is in it, as
 * its creator, in the same transaction (part 2 of access).
 */
async function insertProject(
  tx: CommandTx,
  input: { companyId: CompanyId; name: ProjectName; attemptKey: string; hostLabel: HostLabel },
  creator: PersonId,
): Promise<ProjectRow> {
  const id = ProjectId.parse(randomBytes(16).toString('hex'))
  try {
    const [row] = await tx
      .insert(project)
      .values({ id, ...input, createdAt: sql`statement_timestamp()` })
      .returning(columns)
    await tx
      .insert(projectMember)
      .values({ companyId: input.companyId, projectId: id, personId: creator, creator: true })
    return ProjectRow.parse(row)
  } catch (error) {
    const violated = violatedConstraint(error)
    if (violated === NAME_KEY) throw new Failure('PROJECT_NAME_TAKEN', { cause: error })
    if (violated === ADDRESS_KEY) throw new Failure('PROJECT_ADDRESS_TAKEN', { cause: error })
    throw error
  }
}

/** The Project this attempt already made; the same key with another name is another request (code C37). */
async function replayOf(
  tx: CommandTx,
  input: { companyId: CompanyId; name: ProjectName; attemptKey: string },
): Promise<ProjectRow | undefined> {
  const [row] = await tx
    .select(columns)
    .from(project)
    .where(and(eq(project.companyId, input.companyId), eq(project.attemptKey, input.attemptKey)))
  if (row === undefined) return undefined
  if (row.name !== input.name) throw new Failure('IDEMPOTENCY_CONFLICT')
  return ProjectRow.parse(row)
}

type CreationRequest = { door: Door; name: ProjectName; attemptKey: string }
/** The request, and the person and company its door is bound to. */
type Creation = CreationRequest & Door['who']
type Created = { project: Project; created: boolean; databaseCreated: boolean }

/**
 * The company's lock, the admission, then the attempt's: the order every creation keeps, so two at
 * once, or a creation and a deletion of the company, meet in one place (code C65, S8). The door
 * takes the company's lock before it admits, the order a role's removal takes them in. A new attempt
 * learns its address here, before any call to Neon.
 */
async function enterCreation(deps: Deps, tx: CommandTx, input: Creation, admitted: MemberProof) {
  await transactionLock(tx, `conexus.project:${input.companyId}:${input.attemptKey}`)
  const rights = rightsOf(admitted)
  const replay = await replayOf(tx, { ...input })
  if (replay !== undefined) {
    const versions = await versionsOf(deps, tx, replay.id)
    return { kind: 'REPLAY', rights, row: replay, versions } as const
  }
  return { kind: 'NEW', rights, ...(await hostLabelFor(deps, tx, input)) } as const
}

/**
 * Creates a Project. A company with no database reserves the right to prepare it in a first
 * transaction, calls Neon with none open, and records the database with the Project in a second
 * (data D22): a claim that ends without the Project lets the next attempt find the database by its key.
 */
function creating<T>(input: Creation, work: (tx: CommandTx, admitted: MemberProof) => Promise<T>) {
  return input.door.write(work, { lockCompany: true })
}

async function create(deps: Deps, request: CreationRequest): Promise<Created> {
  const { database } = deps
  const input = { ...request, ...request.door.who }
  const scope = memberScope(request.door.who)
  const started = await creating(input, async (tx, admitted) => {
    const entered = await enterCreation(deps, tx, input, admitted)
    const { rights } = entered
    if (entered.kind === 'REPLAY') {
      const { row, versions } = entered
      return { kind: 'DONE', created: false, row, rights, versions } as const
    }
    if ((await claimDatabase(tx, input.companyId)) === 'CLAIMED') {
      return { kind: 'CLAIMED', rights, nickname: entered.nickname } as const
    }
    const row = await insertProject(tx, { ...input, hostLabel: entered.hostLabel }, input.personId)
    return { kind: 'DONE', created: true, row, rights } as const
  })
  if (started.kind === 'DONE') {
    const { row, rights, created, versions } = started
    return { project: viewOf(deps, { row, rights, versions }), created, databaseCreated: false }
  }
  const { nickname } = started
  const prepared = await prepareDatabase(deps.neon, { companyId: input.companyId, nickname })
  if (prepared.kind !== 'READY') {
    // A refusal leaves nothing in Neon, so the next attempt may go at once; silence may have left a project.
    if (prepared.kind === 'REFUSED')
      await database.command(scope, (tx) => releaseClaim(tx, input.companyId))
    throw new Failure('COMPANY_DATABASE_UNAVAILABLE')
  }
  try {
    return await creating(input, async (tx, admitted) => {
      const entered = await enterCreation(deps, tx, input, admitted)
      const { rights } = entered
      if (entered.kind === 'REPLAY') {
        return {
          project: viewOf(deps, { row: entered.row, rights, versions: entered.versions }),
          created: false,
          databaseCreated: false,
        }
      }
      const databaseCreated = await markReady(tx, {
        companyId: input.companyId,
        neonProjectId: prepared.id,
      })
      const row = await insertProject(
        tx,
        { ...input, hostLabel: entered.hostLabel },
        input.personId,
      )
      return {
        project: viewOf(deps, { row, rights }),
        created: true,
        databaseCreated,
      }
    })
  } catch (error) {
    // The project in Neon stays, and the next attempt finds it by its key instead of waiting out the claim.
    await database
      .command(scope, (tx) => releaseClaim(tx, input.companyId))
      .catch((releaseError: unknown) => logFailure(deps.log, databaseFailure(releaseError)))
    throw error
  }
}

type OfProject = { person: Person; companyId: CompanyId; projectId: ProjectId }

/**
 * Deletes a Project for an owner or administrator who typed its name; the company's database stays.
 * A first transaction marks it, so every read and its app's host see it gone at once; its app's
 * Workers, schema and logins go with no transaction open (data D22), then its row. What the app's
 * removal could not finish stays marked for the repair at start; the same request resumes it.
 */
async function remove(deps: Deps, input: OfProject & { name: ProjectName }) {
  const who = { personId: input.person.id, companyId: input.companyId }
  const scope = memberScope(who)
  const ids = { companyId: input.companyId, projectId: input.projectId }
  await deps.identity.commandAs(who, 'deleteProject', async (tx, proof) => {
    const [row] = await tx
      .select({ name: project.name, deletingSince: project.deletingSince })
      .from(project)
      .where(and(ofProject(ids), projectAccess(tx, { kind: 'PERSON', proof })))
    const marked = row !== undefined && row.deletingSince !== null
    if (row === undefined || (marked && row.name !== input.name)) throw new Failure('NOT_FOUND')
    if (row.name !== input.name) throw new Failure('PROJECT_NAME_MISMATCH')
    if (marked) return
    await deps.appRemoval.claimForDeletion(tx, ids)
    await tx
      .update(project)
      .set({ deletingSince: sql`statement_timestamp()` })
      .where(and(ofProject(ids), isNull(project.deletingSince)))
  })
  if ((await deps.appRemoval.removeProjectApp({ scope, ...ids })) === 'LEFT') return
  await finishMarkedProject(deps, { scope, ...ids })
}

type Ids = Pick<OfProject, 'companyId' | 'projectId'>

/** The Projeto as its admitted reader reads it; not found when gone or not theirs (S10). */
async function readIn(deps: Deps, tx: ReadTx, admitted: MemberProof, ids: Ids) {
  if ((await liveProjectOf(tx, ids, { kind: 'PERSON', proof: admitted })) === undefined)
    throw new Failure('NOT_FOUND')
  const [row] = await tx.select(columns).from(project).where(ofProject(ids))
  if (row === undefined) throw new Failure('NOT_FOUND')
  const rights = rightsOf(admitted)
  const versions = await versionsOf(deps, tx, ids.projectId)
  return { project: viewOf(deps, { row: ProjectRow.parse(row), rights, versions }) }
}

function get(deps: Deps, input: OfProject) {
  const who = { personId: input.person.id, companyId: input.companyId }
  return deps.identity.readAs(who, 'readProjects', (tx, admitted) =>
    readIn(deps, tx, admitted, input),
  )
}

/** Every label of a company ends in its one nickname, so the first part names one Projeto there. */
function getByName(
  deps: Deps,
  input: { person: Person; companyId: CompanyId; project: ProjectAddressName },
) {
  const { companyId } = input
  const who = { personId: input.person.id, companyId }
  return deps.identity.readAs(who, 'readProjects', async (tx, admitted) => {
    const [named] = await tx
      .select({ id: project.id })
      .from(project)
      .where(
        and(
          eq(project.companyId, companyId),
          sql`split_part(${project.hostLabel}, '--', 1) = ${input.project}`,
        ),
      )
    if (named === undefined) throw new Failure('NOT_FOUND')
    const ids = { companyId, projectId: ProjectId.parse(named.id) }
    return readIn(deps, tx, admitted, ids)
  })
}

/** The text as the letters of a `LIKE`: `\`, `%` and `_` stand for themselves (Postgres's default escape). */
function likeText(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&')
}

/**
 * The company's Projects the person is in by name, all or those whose name holds `q`, 50 a page
 * (code C44), and whether its database is ready.
 */
function list(
  deps: Deps,
  input: { person: Person; companyId: CompanyId; page: string | undefined; q: string | undefined },
) {
  const { companyId } = input
  return deps.identity.readAs(
    { personId: input.person.id, companyId },
    'readProjects',
    async (tx, proof) => {
      const key = pageKey(input.page, ProjectId)
      const rows = await tx
        .select(columns)
        .from(project)
        .where(
          and(
            eq(project.companyId, companyId),
            isNull(project.deletingSince),
            projectAccess(tx, { kind: 'PERSON', proof }),
            input.q === undefined ? undefined : ilike(project.name, `%${likeText(input.q)}%`),
            after(sql`(${project.name}, ${project.id})`, key, (id) =>
              tx
                .select({ name: project.name, id: project.id })
                .from(project)
                .where(and(eq(project.id, id), eq(project.companyId, companyId))),
            ),
          ),
        )
        .orderBy(asc(project.name), asc(project.id))
        .limit(PAGE_SIZE + 1)
      const listed = pageOf(
        rows.map((row) => ProjectRow.parse(row)),
        (row) => row.id,
      )
      const ids = listed.rows.map((row) => row.id)
      const versions = await deps.appVersionsOf(tx, ids)
      const [ready] = await tx
        .select({ companyId: companyDatabase.companyId })
        .from(companyDatabase)
        .where(and(eq(companyDatabase.companyId, companyId), eq(companyDatabase.state, 'ready')))
      return {
        projects: listed.rows.map((row) => summaryOf(row, versions.get(row.id))),
        next: listed.next,
        databaseReady: ready !== undefined,
      }
    },
  )
}

export function createProjectStore(deps: Deps) {
  return Object.freeze({
    list: (input: Parameters<typeof list>[1]) => list(deps, input),
    get: (input: OfProject) => get(deps, input),
    getByName: (input: Parameters<typeof getByName>[1]) => getByName(deps, input),
    create: (input: CreationRequest) => create(deps, input),
    remove: (input: OfProject & { name: ProjectName }) => remove(deps, input),
  })
}

export type ProjectStore = ReturnType<typeof createProjectStore>
