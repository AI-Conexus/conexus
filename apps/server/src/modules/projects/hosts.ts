import type { CallerAccess } from '@conexus/app-contract'
import type { AppEntry, AppEnvironment, CompanyId, HostLabel, PersonId } from '@conexus/contracts'
import {
  appHostOf,
  CompanyId as CompanyIdSchema,
  HostLabel as HostLabelSchema,
  ProjectId,
  previewHostOf,
} from '@conexus/contracts'
import type { SQL } from 'drizzle-orm'
import { and, eq, exists, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Database, ReadTx } from '../../infra/database/database.ts'
import { memberScope } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import type { IdentityPorts, MemberProof } from '../../platform/identity/index.ts'
import { roleAllows } from '../../platform/identity/index.ts'
import type { PublishedRolesOf } from './ports.ts'
import { appAccess, project, projectMember } from './schema.ts'

const HostRow = z.object({ project_id: ProjectId, company_id: CompanyIdSchema })

/**
 * The Projeto and company a host names. The Hub knows no company yet, so it asks the one function
 * that reads every company's labels and answers only these two ids (migration app_grants).
 */
export async function projectOfHost(
  database: Database,
  label: HostLabel,
): Promise<{ projectId: ProjectId; companyId: CompanyId } | undefined> {
  const rows = await database.installationRead((tx) =>
    tx.execute(sql`select project_id, company_id from projects.project_of_host(${label})`),
  )
  const [row] = rows.rows.map((found) => HostRow.parse(found))
  return row === undefined ? undefined : { projectId: row.project_id, companyId: row.company_id }
}

const AppOfPerson = z.object({
  project_name: z.string().min(1),
  company_name: z.string().min(1),
  host_label: HostLabelSchema.nullable(),
})

/**
 * A Projeto's addresses: its app's host name and its Prévia's; none for a Projeto made before
 * addresses, and no Prévia's for a label that leaves no room for the mark.
 */
export function addressesOf(label: HostLabel | null, appsDomain: string) {
  const preview = label === null ? undefined : previewHostOf(label)
  return {
    address: label === null ? null : appHostOf({ label, appsDomain }),
    previewAddress: preview === undefined ? null : appHostOf({ label: preview, appsDomain }),
  }
}

/**
 * The apps a person uses, from every company, through the one function that reads their rows
 * (migration e18_app_grants): each with its company and the address it opens at. A Projeto made
 * before addresses has none to open, so it is not listed.
 */
export async function appsOfPerson(
  deps: { database: Database; appsDomain: string },
  personId: PersonId,
): Promise<AppEntry[]> {
  const rows = await deps.database.installationRead((tx) =>
    tx.execute(sql`select project_name, company_name, host_label
      from projects.apps_of_person(${personId}) order by project_name, company_name`),
  )
  return rows.rows.flatMap((found) => {
    const row = AppOfPerson.parse(found)
    if (row.host_label === null) return []
    const address = appHostOf({ label: row.host_label, appsDomain: deps.appsDomain })
    return [{ projectName: row.project_name, companyName: row.company_name, address }]
  })
}

/** Whether a person may open the Projeto's app now, and how they hold it. */
export type AppAdmission =
  | { kind: 'ADMITTED'; projectName: string; access: CallerAccess }
  | Refused
  | { kind: 'NOT_FOUND' }

type Asked = {
  personId: PersonId
  companyId: CompanyId
  projectId: ProjectId
  environment: AppEnvironment
}

export type Roles = readonly { name: string; label: string }[]

/**
 * Whether the role names one the published version declares; an app that declares none takes no
 * role. A role it stops declaring stays on the row, and admits as none (step 18).
 */
export function declared(roles: Roles, role: string | null): boolean {
  if (role === null) return roles.length === 0
  return roles.some((one) => one.name === role)
}

type ListDeps = { identity: IdentityPorts; publishedRolesOf: PublishedRolesOf }

/**
 * A person on the app's list holds it by their row, read now (S8): the role it names, or none when
 * the published version stopped declaring it; a row with `every_role`, which only the migration to
 * the list wrote, holds every role, as every member did before it. Without a row, the refusal of
 * who reaches no Projeto stands.
 */
async function appUserOf(
  deps: ListDeps,
  tx: ReadTx,
  input: Asked,
  refused: Refused,
): Promise<CallerAccess | Refused> {
  const { personId, companyId, projectId } = input
  const [row] = await tx
    .select({ role: appAccess.role, everyRole: appAccess.everyRole })
    .from(appAccess)
    .where(
      and(
        eq(appAccess.projectId, projectId),
        eq(appAccess.companyId, companyId),
        eq(appAccess.personId, personId),
      ),
    )
  if (row === undefined) return refused
  try {
    await deps.identity.admitAppUser(tx, { companyId })
  } catch (error) {
    return refusalOf(error)
  }
  if (row.everyRole) return { kind: 'BUILDER' }
  const { roles } = await deps.publishedRolesOf(tx, projectId)
  return { kind: 'USER', role: declared(roles, row.role) ? row.role : null }
}

async function projectIn(tx: ReadTx, input: Asked, access: CallerAccess): Promise<AppAdmission> {
  const [row] = await tx
    .select({ name: project.name })
    .from(project)
    .where(
      and(
        eq(project.id, input.projectId),
        eq(project.companyId, input.companyId),
        isNull(project.deletingSince),
      ),
    )
  if (row === undefined) return { kind: 'NOT_FOUND' } as const
  return { kind: 'ADMITTED', projectName: row.name, access } as const
}

type Refused = { kind: 'REFUSED'; reason: string }

/** Admission refuses with the same not-found for every reason (S10); the log keeps which. */
function refusalOf(error: unknown): Refused {
  if (!(error instanceof Failure) || error.code !== 'NOT_FOUND') throw error
  const { reason } = error.details
  return { kind: 'REFUSED', reason: typeof reason === 'string' ? reason : 'UNKNOWN' }
}

/**
 * Admission first, then the Projeto: a person taken out, or a company being deleted, is refused
 * even for a Projeto still there; a Projeto deleted is not found for whoever may open it. Who is in
 * the Projeto (`projectAccess`) enters the Prévia and the published app as its builder, holding
 * every role. Anyone else, a member or not, reaches only the published app, by its list. The Prévia
 * and a conference also ask `reachesAppData` for the app's database, in `apps/handoff.ts`:
 * `projects` reads no manifest and no lake table (code C4).
 */
export async function admitToApp(
  deps: { database: Database } & ListDeps,
  input: Asked,
): Promise<AppAdmission> {
  const who = { personId: input.personId, companyId: input.companyId }
  let refused: Refused
  try {
    return await deps.identity.readAs(who, 'readProjects', async (tx, proof) => {
      const live = await liveProjectOf(tx, input, { kind: 'PERSON', proof })
      if (live === undefined) return { kind: 'NOT_FOUND' } as const
      const access = { kind: 'BUILDER' } as const
      return { kind: 'ADMITTED', projectName: live.name, access } as const
    })
  } catch (error) {
    refused = refusalOf(error)
  }
  if (input.environment !== 'published' || refused.reason === 'DELETING') return refused
  return deps.database.read(memberScope(who), async (tx) => {
    const access = await appUserOf(deps, tx, input, refused)
    return access.kind === 'REFUSED' ? access : projectIn(tx, input, access)
  })
}

type OfProject = { companyId: CompanyId; projectId: ProjectId }

/**
 * Who asks for a Projeto: a member, by the proof their admission gave, or the Hub itself, with no
 * person (the repair at start, the Studio's label, a send's check that nothing is being deleted).
 */
export type ProjectReader = { kind: 'PERSON'; proof: MemberProof } | { kind: 'SYSTEM' }

/** The person whose row in `project_member` decides, or what decides without one. */
function deciderOf(reader: ProjectReader): PersonId | 'ALL' | 'NONE' {
  if (reader.kind === 'SYSTEM') return 'ALL'
  const { role, personId } = reader.proof
  if (roleAllows(role, { project: ['readAll'] })) return 'ALL'
  return roleAllows(role, { project: ['read'] }) ? personId : 'NONE'
}

function memberRow(
  ids: { companyId: SQL | CompanyId; projectId: SQL | ProjectId },
  personId: PersonId,
) {
  return and(
    eq(projectMember.companyId, ids.companyId),
    eq(projectMember.projectId, ids.projectId),
    eq(projectMember.personId, personId),
  )
}

/**
 * Whether the reader reaches the Projeto of the row: the one predicate every door asks (part 2 of
 * access, F2). An owner or an administrator reaches every one; a developer, the ones with their row
 * in `project_member`; a member, none.
 */
export function projectAccess(tx: ReadTx, reader: ProjectReader): SQL {
  const decider = deciderOf(reader)
  if (decider === 'ALL') return sql`true`
  if (decider === 'NONE') return sql`false`
  return exists(
    tx
      .select({ one: sql`1` })
      .from(projectMember)
      .where(
        memberRow({ companyId: sql`${project.companyId}`, projectId: sql`${project.id}` }, decider),
      ),
  )
}

/**
 * Holds the person's row in `project_member` until the write commits, so a removal from the Projeto
 * waits for the write that it decided (S8). A read-only transaction cannot hold a row and needs
 * none: the lock comes from the transaction, not from the proof, which does not know whether its
 * action holds rows.
 */
async function holdRow(tx: ReadTx, ids: OfProject, reader: ProjectReader): Promise<void> {
  const decider = deciderOf(reader)
  if (decider === 'ALL' || decider === 'NONE') return
  const mode = await tx.execute(sql`select current_setting('transaction_read_only') as read_only`)
  if (z.object({ read_only: z.string() }).parse(mode.rows[0]).read_only === 'on') return
  await tx
    .select({ personId: projectMember.personId })
    .from(projectMember)
    .where(memberRow(ids, decider))
    .for('share')
}

/**
 * The Projeto of the company, unless deleted or marked for deletion: what a version is sent to and
 * put back on, with the label its app's host has, none before addresses (code C4). A live Projeto
 * the reader does not reach is refused with the same not-found every door answers, its reason
 * `NOT_SHARED` only in the log (S10).
 */
export async function liveProjectOf(
  tx: ReadTx,
  ids: OfProject,
  reader: ProjectReader,
): Promise<{ name: string; hostLabel: HostLabel | null } | undefined> {
  await holdRow(tx, ids, reader)
  const [row] = await tx
    .select({
      name: project.name,
      hostLabel: project.hostLabel,
      reached: sql<boolean>`${projectAccess(tx, reader)}`,
    })
    .from(project)
    .where(
      and(
        eq(project.id, ids.projectId),
        eq(project.companyId, ids.companyId),
        isNull(project.deletingSince),
      ),
    )
  if (row === undefined) return undefined
  if (!row.reached) throw new Failure('NOT_FOUND', { details: { reason: 'NOT_SHARED' } })
  const hostLabel = row.hostLabel === null ? null : HostLabelSchema.parse(row.hostLabel)
  return { name: row.name, hostLabel }
}

/**
 * The address label a company's live Projeto has, from an app id the Builder was given: none when
 * the id names no live Projeto of the company, or one with no address yet (code C4).
 */
export async function hostLabelOfProject(
  database: Database,
  // biome-ignore lint/plugin: the app id is the Builder's opaque key, parsed to a ProjectId here (C23)
  input: { companyId: CompanyId; appId: string },
): Promise<HostLabel | undefined> {
  const projectId = ProjectId.safeParse(input.appId)
  if (!projectId.success) return undefined
  const found = await database.read(
    { kind: 'COMPANY', companyId: input.companyId, personId: null },
    (tx) =>
      liveProjectOf(
        tx,
        { companyId: input.companyId, projectId: projectId.data },
        { kind: 'SYSTEM' },
      ),
  )
  return found?.hostLabel ?? undefined
}

/** The names of the company's live Projetos among `ids`, by id; a Projeto deleted or marked is left out. */
export function liveProjectNamesOf(
  tx: ReadTx,
  input: { companyId: CompanyId; ids: readonly ProjectId[] },
): Promise<Map<ProjectId, string>> {
  return reachedProjectNamesOf(tx, input, { kind: 'SYSTEM' })
}

export async function reachedProjectNamesOf(
  tx: ReadTx,
  input: { companyId: CompanyId; ids: readonly ProjectId[] },
  reader: ProjectReader,
): Promise<Map<ProjectId, string>> {
  if (input.ids.length === 0) return new Map()
  const rows = await tx
    .select({ id: project.id, name: project.name })
    .from(project)
    .where(
      and(
        eq(project.companyId, input.companyId),
        inArray(project.id, [...input.ids]),
        isNull(project.deletingSince),
        projectAccess(tx, reader),
      ),
    )
  return new Map(rows.map((row) => [ProjectId.parse(row.id), row.name]))
}
