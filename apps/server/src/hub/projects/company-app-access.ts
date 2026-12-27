import type { CompanyAppPerson, CompanyId, Person } from '@conexus/contracts'
import {
  HostLabel,
  PAGE_SIZE,
  PersonId as PersonIdSchema,
  ProjectId as ProjectIdSchema,
  projectAddressNameOf,
} from '@conexus/contracts'
import { and, asc, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm'
import type { ReadTx } from '../../infra/database/database.ts'
import { after, pageKey, pageOf } from '../../infra/http/pages.ts'
import type { AccessDeps } from './app-access.ts'
import { whoOf } from './app-access.ts'
import { appAccess, project } from './tables.ts'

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
        hostLabel: project.hostLabel,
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
              projectAddressName:
                app.hostLabel === null
                  ? null
                  : projectAddressNameOf(HostLabel.parse(app.hostLabel)),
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
