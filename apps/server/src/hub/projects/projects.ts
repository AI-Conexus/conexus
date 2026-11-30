import { randomBytes } from 'node:crypto'
import type { CompanyId, Person, PersonId, Project, ProjectName } from '@conexus/hub-api'
import { HostLabel, hostLabelOf, PAGE_SIZE, ProjectId } from '@conexus/hub-api'
import { and, asc, eq, ilike, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { AppsDomain } from '../../platform/config.ts'
import type { CommandTx, Database, ReadTx } from '../../platform/database.ts'
import {
  databaseFailure,
  memberScope,
  transactionLock,
  violatedConstraint,
} from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { Failure, logFailure } from '../../platform/failure.ts'
import type { NeonProjects } from '../../platform/neon.ts'
import { after, pageKey, pageOf } from '../../platform/pages.ts'
import type { IdentityPorts, MemberProof } from '../identity/public.ts'
import { claimDatabase, markReady, prepareDatabase, releaseClaim } from './company-database.ts'
import { addressesOf } from './hosts.ts'
import { finishMarkedProject, ofProject } from './marked.ts'
import type {
  AppRemoval,
  AppVersionsOf,
  ProjectConversationRelease,
  PublishRequestOf,
} from './ports.ts'
import { companyDatabase, project } from './tables.ts'

type Deps = {
  database: Database
  identity: IdentityPorts
  appRemoval: AppRemoval
  appVersionsOf: AppVersionsOf
  publishRequestOf: PublishRequestOf
  releaseConversations: ProjectConversationRelease
  neon: NeonProjects
  log: FailureLog
  appsDomain: AppsDomain
}

const NAME_KEY = 'project_company_name_key'
const ADDRESS_KEY = 'project_host_label_key'
const ProjectRow = z.object({
  id: ProjectId,
  name: z.string().min(1),
  createdAt: z.date(),
  hostLabel: HostLabel.nullable(),
})
type ProjectRow = z.infer<typeof ProjectRow>

const columns = {
  id: project.id,
  name: project.name,
  createdAt: project.createdAt,
  hostLabel: project.hostLabel,
}

type Versions = Pick<Project, 'appVersion' | 'publishedVersion'>

function summaryOf(
  row: ProjectRow,
  versions: Versions = { appVersion: null, publishedVersion: null },
) {
  return { id: row.id, name: row.name, createdAt: row.createdAt.toISOString(), ...versions }
}

/** What the admitted viewer may do to a Project: the Hub's answer, never the screen's (code C26). */
function rightsOf(admitted: MemberProof) {
  return { mayDelete: admitted.may('deleteProject'), mayPublish: admitted.may('publishAppVersion') }
}

type Rights = ReturnType<typeof rightsOf>
type Reader = { companyId: CompanyId; personId: PersonId; decides: boolean }

async function appOf(deps: Deps, tx: ReadTx, projectId: ProjectId, reader: Reader) {
  const versions = (await deps.appVersionsOf(tx, [projectId])).get(projectId)
  const publishRequest = await deps.publishRequestOf(tx, { ...reader, projectId })
  return { versions, publishRequest }
}

type AppOf = Awaited<ReturnType<typeof appOf>>

function viewOf(deps: Deps, input: { row: ProjectRow; rights: Rights; app?: AppOf }): Project {
  const publishRequest = input.app?.publishRequest ?? null
  const shown = { publishRequest, ...addressesOf(input.row.hostLabel, deps.appsDomain) }
  return { ...summaryOf(input.row, input.app?.versions), ...input.rights, ...shown }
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
 * at once: "Ação" after "Acao" is another name with the same address.
 */
async function insertProject(
  tx: CommandTx,
  input: { companyId: CompanyId; name: ProjectName; attemptKey: string; hostLabel: HostLabel },
): Promise<ProjectRow> {
  const id = ProjectId.parse(randomBytes(16).toString('hex'))
  try {
    const [row] = await tx
      .insert(project)
      .values({ id, ...input, createdAt: sql`statement_timestamp()` })
      .returning(columns)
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

type Creation = { person: Person; companyId: CompanyId; name: ProjectName; attemptKey: string }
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
    const reader = {
      companyId: input.companyId,
      personId: input.person.id,
      decides: admitted.may('decideRequest'),
    }
    const app = await appOf(deps, tx, replay.id, reader)
    return { kind: 'REPLAY', rights, row: replay, app } as const
  }
  return { kind: 'NEW', rights, ...(await hostLabelFor(deps, tx, input)) } as const
}

/**
 * Creates a Project. A company with no database reserves the right to prepare it in a first
 * transaction, calls Neon with none open, and records the database with the Project in a second
 * (data D22): a claim that ends without the Project lets the next attempt find the database by its key.
 */
function creating<T>(
  deps: Deps,
  input: Creation,
  work: (tx: CommandTx, admitted: MemberProof) => Promise<T>,
) {
  const who = { personId: input.person.id, companyId: input.companyId }
  return deps.identity.commandAs(who, 'createProject', work, { lockCompany: true })
}

async function create(deps: Deps, input: Creation): Promise<Created> {
  const { database } = deps
  const scope = memberScope({ personId: input.person.id, companyId: input.companyId })
  const started = await creating(deps, input, async (tx, admitted) => {
    const entered = await enterCreation(deps, tx, input, admitted)
    const { rights } = entered
    if (entered.kind === 'REPLAY') {
      const { row, app } = entered
      return { kind: 'DONE', created: false, row, rights, app } as const
    }
    if ((await claimDatabase(tx, input.companyId)) === 'CLAIMED') {
      return { kind: 'CLAIMED', rights, nickname: entered.nickname } as const
    }
    const row = await insertProject(tx, { ...input, hostLabel: entered.hostLabel })
    return { kind: 'DONE', created: true, row, rights } as const
  })
  if (started.kind === 'DONE') {
    const { row, rights, created, app } = started
    return { project: viewOf(deps, { row, rights, app }), created, databaseCreated: false }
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
    return await creating(deps, input, async (tx, admitted) => {
      const entered = await enterCreation(deps, tx, input, admitted)
      const { rights } = entered
      if (entered.kind === 'REPLAY') {
        return {
          project: viewOf(deps, { row: entered.row, rights, app: entered.app }),
          created: false,
          databaseCreated: false,
        }
      }
      const databaseCreated = await markReady(tx, {
        companyId: input.companyId,
        neonProjectId: prepared.id,
      })
      const row = await insertProject(tx, { ...input, hostLabel: entered.hostLabel })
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
  await deps.identity.commandAs(who, 'deleteProject', async (tx) => {
    const [row] = await tx
      .select({ name: project.name, deletingSince: project.deletingSince })
      .from(project)
      .where(ofProject(ids))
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

function get(deps: Deps, input: OfProject) {
  const who = { personId: input.person.id, companyId: input.companyId }
  return deps.identity.readAs(who, 'readProjects', async (tx, admitted) => {
    const [row] = await tx
      .select(columns)
      .from(project)
      .where(and(ofProject(input), isNull(project.deletingSince)))
    if (row === undefined) throw new Failure('NOT_FOUND')
    const rights = rightsOf(admitted)
    const reader = {
      companyId: input.companyId,
      personId: input.person.id,
      decides: admitted.may('decideRequest'),
    }
    const app = await appOf(deps, tx, input.projectId, reader)
    return { project: viewOf(deps, { row: ProjectRow.parse(row), rights, app }) }
  })
}

/** The text as the letters of a `LIKE`: `\`, `%` and `_` stand for themselves (Postgres's default escape). */
function likeText(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&')
}

/** The company's Projects by name, all or those whose name holds `q`, 50 a page (code C44), and whether its database is ready. */
function list(
  deps: Deps,
  input: { person: Person; companyId: CompanyId; page: string | undefined; q: string | undefined },
) {
  const { companyId } = input
  return deps.identity.readAs(
    { personId: input.person.id, companyId },
    'readProjects',
    async (tx) => {
      const key = pageKey(input.page, ProjectId)
      const rows = await tx
        .select(columns)
        .from(project)
        .where(
          and(
            eq(project.companyId, companyId),
            isNull(project.deletingSince),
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
    create: (input: Creation) => create(deps, input),
    remove: (input: OfProject & { name: ProjectName }) => remove(deps, input),
  })
}

export type ProjectStore = ReturnType<typeof createProjectStore>
