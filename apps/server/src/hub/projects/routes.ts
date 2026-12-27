import {
  cancelAppInvitation,
  changeAppAccess,
  createProject,
  deleteProject,
  getProject,
  getProjectByName,
  inviteToApp,
  listAppAccess,
  listCompanyAppAccess,
  listCompanyApps,
  listMyApps,
  listProjectPeople,
  listProjects,
  revokeAllAppAccess,
  revokeAppAccess,
  shareProject,
  unshareProject,
} from '@conexus/contracts'
import type { FastifyInstance } from 'fastify'
import { memberScope } from '../../infra/database/database.ts'
import { answering } from '../../infra/edit/edit.ts'
import type { FailureLog } from '../../infra/failure.ts'
import { answer, serve } from '../../infra/http/http.ts'
import { deliveredOrRefused, serveMember } from '../../platform/identity/index.ts'
import type { AccessDeps } from './app-access.ts'
import { putAccess, readProjectAccess, revokeAccess } from './app-access.ts'
import { inviteToAppCommand } from './app-invitation-invite.ts'
import {
  appInvitationOf,
  cancelAppInvitationCommand,
  markAppInvitationMailed,
} from './app-invitations.ts'
import { readCompanyAccess } from './company-app-access.ts'
import { readCompanyApps } from './company-apps.ts'
import { appsOfPerson } from './hosts.ts'
import { readProjectPeople, shareWith, takeOut } from './project-people.ts'
import type { ProjectStore } from './projects.ts'

/** Who uses the company's apps (step 18): a change names who acted and on whom, by ids (S41). */
function registerAccessRoutes(app: FastifyInstance, deps: AccessDeps): void {
  // One Projeto's app or all of them: one line per app taken.
  async function revoked(input: Parameters<typeof revokeAccess>[1], log: FailureLog) {
    const { companyId, personId } = input
    for (const projectId of await revokeAccess(deps, input))
      log.info({ companyId, personId, projectId, by: input.person.id }, 'APP_ACCESS_REVOKED')
    return answer(undefined)
  }
  serve(app, listAppAccess, async ({ person, params }) =>
    answer(await readProjectAccess(deps, { person, ...params })),
  )
  serve(app, changeAppAccess, async ({ person, params, edit, log }) => {
    const changed = await putAccess(deps, { person, ...params }, edit)
    const { role } = changed.answer
    const fields = { ...params, by: person.id }
    log.info(role === null ? fields : { ...fields, role }, 'APP_ACCESS_CHANGED')
    return answering(changed, (listed) => answer({ person: listed }))
  })
  serve(app, revokeAppAccess, ({ person, params, log }) => revoked({ person, ...params }, log))
  serve(app, listCompanyAppAccess, async ({ person, params, query }) =>
    answer(await readCompanyAccess(deps, { person, ...params }, query.page)),
  )
  serve(app, revokeAllAppAccess, ({ person, params, log }) => revoked({ person, ...params }, log))
  serve(app, listCompanyApps, async ({ person, params }) =>
    answer({ apps: await readCompanyApps(deps, { person, ...params }) }),
  )
  serve(app, listMyApps, async ({ person }) =>
    answer({ apps: await appsOfPerson(deps, person.id) }),
  )
}

/** Who is in a Projeto (part 2 of access): a change names who acted and on whom, by ids (S41). */
function registerPeopleRoutes(app: FastifyInstance, deps: AccessDeps): void {
  serve(app, listProjectPeople, async ({ person, params }) =>
    answer(await readProjectPeople(deps, { person, ...params })),
  )
  serve(app, shareProject, async ({ person, params, log }) => {
    if (await shareWith(deps, { person, ...params }))
      log.info({ ...params, by: person.id }, 'PROJECT_SHARED')
    return answer(undefined)
  })
  serve(app, unshareProject, async ({ person, params, log }) => {
    if (await takeOut(deps, { person, ...params }))
      log.info({ ...params, by: person.id }, 'PROJECT_UNSHARED')
    return answer(undefined)
  })
}

/** An invitation to use one app, the e-mail after the commit as for the company's (step 18, I). */
function registerAppInvitationRoutes(app: FastifyInstance, deps: AccessDeps): void {
  const invite = inviteToAppCommand(deps)
  const cancel = cancelAppInvitationCommand(deps)
  serve(app, inviteToApp, async ({ person, params, body, attemptKey, log, signal }) => {
    const made = await invite({ person, ...params, ...body, attemptKey })
    const { companyId, projectId } = params
    if (made.created) log.info({ companyId, projectId }, 'APP_INVITATION_CREATED')
    if (made.mail !== undefined) {
      const link = `${deps.publicOrigin}/invitations/${made.row.id}`
      const scope = memberScope({ personId: person.id, companyId })
      const mail = { scope, invitation: made.mail.sent, ...made.mail, link, signal }
      deliveredOrRefused(
        await deps.identity.mailInvitation({ ...mail, mark: markAppInvitationMailed }),
      )
    }
    return answer({ invitation: appInvitationOf(made.row) })
  })

  serve(app, cancelAppInvitation, async ({ person, params, log }) => {
    if (await cancel({ person, ...params }))
      log.info({ companyId: params.companyId, projectId: params.projectId }, 'INVITATION_CANCELED')
    return answer(undefined)
  })
}

export function registerProjectRoutes(
  app: FastifyInstance,
  projects: ProjectStore,
  access: AccessDeps,
): void {
  registerAccessRoutes(app, access)
  registerAppInvitationRoutes(app, access)
  registerPeopleRoutes(app, access)
  serve(app, listProjects, async ({ person, params, query }) =>
    answer(await projects.list({ person, ...params, page: query.page, q: query.q })),
  )

  serve(app, getProject, async ({ person, params }) =>
    answer(await projects.get({ person, ...params })),
  )

  serve(app, getProjectByName, async ({ person, params }) =>
    answer(await projects.getByName({ person, ...params })),
  )

  serveMember(app, access.identity, createProject, async (input) => {
    const { person, params, body, attemptKey, log, door } = input
    const made = await projects.create({ door, name: body.name, attemptKey })
    if (made.databaseCreated)
      log.info({ by: person.id, companyId: params.companyId }, 'COMPANY_DATABASE_CREATED')
    if (made.created) {
      const fields = { by: person.id, companyId: params.companyId, projectId: made.project.id }
      log.info(fields, 'PROJECT_CREATED')
    }
    return answer({ project: made.project })
  })

  serve(app, deleteProject, async ({ person, params, body, log }) => {
    await projects.remove({ person, ...params, name: body.name })
    log.info(
      { by: person.id, companyId: params.companyId, projectId: params.projectId },
      'PROJECT_DELETED',
    )
    return answer(undefined)
  })
}
