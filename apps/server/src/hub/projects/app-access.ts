import type {
  AppAccessRow,
  CompanyAppPerson,
  CompanyId,
  OfProject,
  Person,
  PersonId,
  ProjectId,
} from '@conexus/hub-api'
import {
  appHostOf,
  HostLabel,
  PAGE_SIZE,
  PersonId as PersonIdSchema,
  ProjectId as ProjectIdSchema,
} from '@conexus/hub-api'
import { and, asc, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm'
import type { AppsDomain } from '../../platform/config.ts'
import type { CommandTx, Database, ReadTx } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { after, pageKey, pageOf } from '../../platform/pages.ts'
import { recordAdmin } from '../audit/public.ts'
import type { IdentityPorts, MemberProof, ProjectApps } from '../identity/public.ts'
import {
  cancelAppInvitationsSentBy,
  cancelOpenAppInvitations,
  openAppInvitations,
} from './app-invitation-rows.ts'
import type { Roles } from './hosts.ts'
import { declared, liveProjectOf } from './hosts.ts'
import type { AppSessionsEnd, PublishedRolesOf } from './ports.ts'
import { appAccess, project } from './tables.ts'

export type AccessDeps = {
  database: Database
  identity: IdentityPorts
  appsDomain: AppsDomain
  publishedRolesOf: PublishedRolesOf
  endAppSessions: AppSessionsEnd
  publicOrigin: string
}

/** The published version's roles, or `APP_NOT_PUBLISHED` before the first Publicar. */
export async function publishedRoles(deps: AccessDeps, tx: ReadTx, projectId: ProjectId) {
  const published = await deps.publishedRolesOf(tx, projectId)
  if (!published.published) throw new Failure('APP_NOT_PUBLISHED', { details: { projectId } })
  return published.roles
}

export async function liveProject(tx: ReadTx, ids: OfProject, proof: MemberProof) {
  const live = await liveProjectOf(tx, ids, { kind: 'PERSON', proof })
  if (live === undefined) throw new Failure('NOT_FOUND', { details: { reason: 'NO_PROJECT' } })
  return live
}

export async function uses(tx: ReadTx, ids: { projectId: ProjectId; personId: PersonId }) {
  const [row] = await tx
    .select({ personId: appAccess.personId })
    .from(appAccess)
    .where(and(eq(appAccess.projectId, ids.projectId), eq(appAccess.personId, ids.personId)))
  return row !== undefined
}

/** The app of a Projeto still there: its name, and the address it opens at. */
export async function appOf(deps: AccessDeps, tx: ReadTx, ids: OfProject) {
  const [row] = await tx
    .select({ name: project.name, label: project.hostLabel })
    .from(project)
    .where(
      and(
        eq(project.id, ids.projectId),
        eq(project.companyId, ids.companyId),
        isNull(project.deletingSince),
      ),
    )
  if (row?.label == null) return undefined
  const label = HostLabel.parse(row.label)
  const address = appHostOf({ label, appsDomain: deps.appsDomain })
  return { projectName: row.name, address }
}

/** What a member's removal and a company invitation ask of Projects, in the caller's transaction (code C4). */
export function projectAppsOf(deps: AccessDeps): Omit<ProjectApps, 'link' | 'publishedBy'> {
  return Object.freeze({
    takeAccess,
    endSessions: (ids) => endSessions(deps, ids),
    cancelSentBy: cancelAppInvitationsSentBy,
  })
}

/** Deletes a person's rows in the company, one Projeto's or all of them, and answers their Projetos. */
async function takeAccess(
  tx: CommandTx,
  ids: { companyId: CompanyId; personId: PersonId; projectId?: ProjectId },
): Promise<ProjectId[]> {
  const rows = await tx
    .delete(appAccess)
    .where(
      and(
        eq(appAccess.companyId, ids.companyId),
        eq(appAccess.personId, ids.personId),
        ids.projectId === undefined ? undefined : eq(appAccess.projectId, ids.projectId),
      ),
    )
    .returning({ projectId: appAccess.projectId })
  return rows.map((row) => ProjectIdSchema.parse(row.projectId))
}

/** Ends the person's sessions in those Projetos' apps, after the commit that took their access. */
async function endSessions(deps: AccessDeps, ids: Parameters<ProjectApps['endSessions']>[0]) {
  for (const projectId of ids.projectIds)
    await deps.endAppSessions({ projectId, personId: ids.personId })
}

export function whoOf(input: { person: Person; companyId: CompanyId }) {
  return { personId: input.person.id, companyId: input.companyId }
}

type Listed = Pick<typeof appAccess.$inferSelect, 'personId' | 'role' | 'everyRole' | 'grantedAt'>

const listed = {
  personId: appAccess.personId,
  role: appAccess.role,
  everyRole: appAccess.everyRole,
  grantedAt: appAccess.grantedAt,
}

/** The rows of the people on the app's list, each with their name. */
async function rowsOf(deps: AccessDeps, tx: ReadTx, input: { rows: Listed[]; roles: Roles }) {
  const ids = input.rows.map((row) => PersonIdSchema.parse(row.personId))
  const named = await deps.identity.peopleNamed(tx, ids)
  return input.rows.flatMap((row): AppAccessRow[] => {
    const person = named.get(PersonIdSchema.parse(row.personId))
    if (person === undefined) return []
    const roleDeclared = declared(input.roles, row.role)
    const { role, everyRole, grantedAt } = row
    return [{ ...person, role, everyRole, roleDeclared, grantedAt: grantedAt.toISOString() }]
  })
}

/** Who is on a Projeto's app list, and which members are not, for who is in the Projeto. */
export function readProjectAccess(deps: AccessDeps, input: OfProject & { person: Person }) {
  return deps.identity.readAs(whoOf(input), 'readAppAccess', async (tx, admitted) => {
    const { companyId, projectId } = input
    await liveProject(tx, input, admitted)
    const { published, roles } = await deps.publishedRolesOf(tx, projectId)
    const rows = await tx
      .select(listed)
      .from(appAccess)
      .where(and(eq(appAccess.projectId, projectId), eq(appAccess.companyId, companyId)))
      .orderBy(asc(appAccess.grantedAt), asc(appAccess.personId))
    const onList = new Set<string>(rows.map((row) => row.personId))
    const members = await deps.identity.companyMembersOf(tx, companyId)
    return {
      roles: [...roles],
      published,
      mayAddMembers: members.filter((one) => !onList.has(one.personId)),
      people: await rowsOf(deps, tx, { rows, roles }),
      invitations: await openAppInvitations(tx, input),
    }
  })
}

/** The company's lock, then the capability to manage who uses its apps: every change's order. */
export const MANAGER_ORDER = { lockCompany: true } as const

type ListChange = OfProject & { person: Person; personId: PersonId; role: string | null }

/**
 * Writes the row of a member of the company, new or changed, and cancels the app invitation still
 * open for their address. Their membership is held until the commit, so a removal from the company
 * waits for the row it takes after it (S8).
 */
async function putMember(tx: CommandTx, deps: AccessDeps, input: ListChange) {
  const { companyId, projectId, personId, role } = input
  const email = (await deps.identity.peopleNamed(tx, [personId])).get(personId)?.email
  if (email !== undefined) await cancelOpenAppInvitations(tx, { companyId, email, projectId })
  return tx
    .insert(appAccess)
    .values({ companyId, projectId, personId, role })
    .onConflictDoUpdate({
      target: [appAccess.projectId, appAccess.personId],
      set: { role, everyRole: false },
    })
    .returning(listed)
}

/** A person from outside the company enters the list by invitation only: their row only changes. */
function changeOutsider(tx: CommandTx, input: ListChange) {
  return tx
    .update(appAccess)
    .set({ role: input.role })
    .where(
      and(
        eq(appAccess.projectId, input.projectId),
        eq(appAccess.companyId, input.companyId),
        eq(appAccess.personId, input.personId),
      ),
    )
    .returning(listed)
}

/**
 * Puts a member on the app's list, or changes the role of a person on it, to one the published
 * version declares, none in an app without roles.
 */
export function putAccess(deps: AccessDeps, input: ListChange) {
  return deps.identity.commandAs(
    whoOf(input),
    'manageAppAccess',
    async (tx, admitted) => {
      await liveProject(tx, input, admitted)
      const roles = await publishedRoles(deps, tx, input.projectId)
      if (!declared(roles, input.role)) throw new Failure('APP_ROLE_UNKNOWN')
      const { companyId, projectId, personId, role } = input
      const member = (await deps.identity.roleOf(tx, companyId, personId, true)) !== undefined
      const written = await (member ? putMember(tx, deps, input) : changeOutsider(tx, input))
      const [person] = await rowsOf(deps, tx, { rows: written, roles })
      if (person === undefined) throw new Failure('NOT_FOUND')
      await recordAdmin(
        tx,
        companyId,
        { personId: input.person.id, kind: 'MEMBER' },
        { kind: 'APP_ACCESS_CHANGED', subjectPersonId: personId, projectId, access: role },
      )
      return person
    },
    MANAGER_ORDER,
  )
}

/**
 * Takes a person's access to the company's apps, one Projeto's or all of them: the rows and their
 * open invitations to those apps in one transaction (D22), then their sessions in those apps, after
 * the commit, through the Hub's login without a company. Should that second step fail, the next
 * call is refused by the admission anyway, and a repeat ends what stayed. Another company's Projeto
 * is `NOT_FOUND`, nothing taken or ended (S6). Answers the Projetos whose row it took.
 */
export async function revokeAccess(
  deps: AccessDeps,
  input: { person: Person; companyId: CompanyId; personId: PersonId; projectId?: ProjectId },
): Promise<ProjectId[]> {
  const { companyId, personId, projectId } = input
  const email = await deps.database.installationRead((tx) => deps.identity.addressOf(tx, personId))
  const taken = await deps.identity.commandAs(
    whoOf(input),
    projectId === undefined ? 'manageCompanyAppAccess' : 'manageAppAccess',
    async (tx, admitted) => {
      if (projectId !== undefined) await liveProject(tx, { companyId, projectId }, admitted)
      if (email !== undefined) await cancelOpenAppInvitations(tx, { companyId, email, projectId })
      const projectIds = await takeAccess(tx, { companyId, personId, projectId })
      for (const taken of projectIds) {
        await recordAdmin(
          tx,
          companyId,
          { personId: input.person.id, kind: 'MEMBER' },
          { kind: 'APP_ACCESS_REVOKED', subjectPersonId: personId, projectId: taken },
        )
      }
      return projectIds
    },
    MANAGER_ORDER,
  )
  // A revoke repeated after its sessions failed to end finds no row, and ends them still.
  await endSessions(deps, { projectIds: projectId === undefined ? taken : [projectId], personId })
  return taken
}

/**
 * The people from outside the company who use its apps, each with every app, for an owner or an
 * administrator: the names of every Projeto with someone from outside are not another
 * developer's to read (part 2 of access, F6).
 */
export function readCompanyAccess(
  deps: AccessDeps,
  input: { person: Person; companyId: CompanyId },
  page: string | undefined,
) {
  return deps.identity.readAs(whoOf(input), 'readCompanyAppAccess', async (tx) => {
    const { companyId } = input
    const members = (await deps.identity.companyMembersOf(tx, companyId)).map((one) => one.personId)
    const key = pageKey(page, PersonIdSchema)
    const live = and(
      eq(appAccess.companyId, companyId),
      notInArray(appAccess.personId, members),
      isNull(project.deletingSince),
    )
    const people = await tx
      .selectDistinct({ personId: appAccess.personId })
      .from(appAccess)
      .innerJoin(project, eq(project.id, appAccess.projectId))
      .where(
        and(
          live,
          after(sql`${appAccess.personId}`, key, (id) => sql`${id}`),
        ),
      )
      .orderBy(asc(appAccess.personId))
      .limit(PAGE_SIZE + 1)
    const paged = pageOf(people, (row) => row.personId)
    const ids = paged.rows.map((row) => PersonIdSchema.parse(row.personId))
    const apps = await tx
      .select({
        personId: appAccess.personId,
        projectId: appAccess.projectId,
        projectName: project.name,
        role: appAccess.role,
      })
      .from(appAccess)
      .innerJoin(project, eq(project.id, appAccess.projectId))
      .where(and(live, inArray(appAccess.personId, ids)))
      .orderBy(asc(project.name), asc(project.id))
    const labels = await labelsOf(deps, tx, apps)
    const named = await deps.identity.peopleNamed(tx, ids)
    return {
      people: ids.flatMap((id): CompanyAppPerson[] => {
        const person = named.get(id)
        if (person === undefined) return []
        const own = apps.filter((app) => app.personId === id)
        return [
          {
            ...person,
            apps: own.map((app) => ({
              projectId: ProjectIdSchema.parse(app.projectId),
              projectName: app.projectName,
              role: app.role,
              roleLabel:
                app.role === null ? null : (labels.get(`${app.projectId}:${app.role}`) ?? null),
            })),
          },
        ]
      }),
      next: paged.next,
    }
  })
}

/** The apps of a company on whose list the person is, with the address each opens at and its role. */
export function readCompanyApps(deps: AccessDeps, input: { person: Person; companyId: CompanyId }) {
  return deps.identity.readAs(whoOf(input), 'readCompany', async (tx) => {
    const rows = await tx
      .select({
        projectId: appAccess.projectId,
        projectName: project.name,
        label: project.hostLabel,
        role: appAccess.role,
      })
      .from(appAccess)
      .innerJoin(project, eq(project.id, appAccess.projectId))
      .where(
        and(
          eq(appAccess.companyId, input.companyId),
          eq(appAccess.personId, input.person.id),
          isNull(project.deletingSince),
        ),
      )
      .orderBy(asc(project.name), asc(project.id))
    return rows.flatMap(({ label, projectId, ...app }) => {
      if (label === null) return []
      const address = appHostOf({ label: HostLabel.parse(label), appsDomain: deps.appsDomain })
      return [{ ...app, projectId: ProjectIdSchema.parse(projectId), address }]
    })
  })
}

async function labelsOf(
  deps: AccessDeps,
  tx: ReadTx,
  rows: readonly Pick<typeof appAccess.$inferSelect, 'projectId'>[],
) {
  const labels = new Map<string, string>()
  for (const projectId of new Set(rows.map((row) => row.projectId))) {
    const { roles } = await deps.publishedRolesOf(tx, ProjectIdSchema.parse(projectId))
    for (const role of roles) labels.set(`${projectId}:${role.name}`, role.label)
  }
  return labels
}
