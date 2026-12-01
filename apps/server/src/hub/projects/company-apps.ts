import type { CompanyId, Person } from '@conexus/hub-api'
import { appHostOf, HostLabel, ProjectId as ProjectIdSchema } from '@conexus/hub-api'
import { and, asc, eq, isNull } from 'drizzle-orm'
import type { AccessDeps } from './app-access.ts'
import { whoOf } from './app-access.ts'
import { appAccess, project } from './tables.ts'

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
