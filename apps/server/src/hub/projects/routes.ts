import {
  acceptAppInvitation,
  cancelAppInvitation,
  changeAppAccess,
  createAppInvitationPassword,
  declineAppInvitation,
  getAppInvitation,
  inviteToApp,
  createProject,
  deleteProject,
  getProject,
  listAppAccess,
  listCompanyAppAccess,
  listMyApps,
  listProjects,
  revokeAllAppAccess,
  revokeAppAccess,
} from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import type { FailureLog } from '../../platform/failure.ts'
import { memberScope } from '../../platform/database.ts'
import { deliveredOrRefused } from '../identity/public.ts'
import { answer, serve } from '../../platform/http.ts'
import type { AccessDeps } from './app-access.ts'
import { changeAccess, readCompanyAccess, readProjectAccess, revokeAccess } from './app-access.ts'
import {
  acceptAppInvitationCommand,
  appInvitationOf,
  cancelAppInvitationCommand,
  createAppInvitationPassword as passwordCommand,
  declineAppInvitationCommand,
  inviteToAppCommand,
  markAppInvitationMailed,
  readAppInvitation,
} from './app-invitations.ts'
import { appsOfPerson } from './hosts.ts'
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
  serve(app, changeAppAccess, async ({ person, params, body, log }) => {
    const changed = await changeAccess(deps, { person, ...params, role: body.role })
    log.info({ ...params, by: person.id, role: body.role }, 'APP_ACCESS_CHANGED')
    return answer({ person: changed })
  })
  serve(app, revokeAppAccess, ({ person, params, log }) => revoked({ person, ...params }, log))
  serve(app, listCompanyAppAccess, async ({ person, params, query }) =>
    answer(await readCompanyAccess(deps, { person, ...params }, query.page)),
  )
  serve(app, revokeAllAppAccess, ({ person, params, log }) => revoked({ person, ...params }, log))
  serve(app, listMyApps, async ({ person }) =>
    answer({ apps: await appsOfPerson(deps, person.id) }),
  )
}

/** An invitation to use one app, the e-mail after the commit as for the company's (step 18, I). */
function registerAppInvitationRoutes(app: FastifyInstance, deps: AccessDeps): void {
  const invite = inviteToAppCommand(deps)
  const cancel = cancelAppInvitationCommand(deps)
  const password = passwordCommand(deps)
  const decline = declineAppInvitationCommand(deps)
  const accept = acceptAppInvitationCommand(deps)
  serve(app, inviteToApp, async ({ person, params, body, attemptKey, log, signal }) => {
    const made = await invite({ person, ...params, ...body, attemptKey })
    const { companyId, projectId } = params
    if (made.created) log.info({ companyId, projectId }, 'APP_INVITATION_CREATED')
    if (made.mail !== undefined) {
      const link = `${deps.publicOrigin}/app-invitations/${made.row.id}`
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

  serve(app, getAppInvitation, async ({ person, params }) =>
    answer({ invitation: await readAppInvitation(deps, { person, ...params }) }),
  )

  serve(app, createAppInvitationPassword, async ({ person, params, body, headers, log }) => {
    await deps.identity.countInvitationAttempt({ headers, log, step: 'PASSWORD' })
    await deps.identity.checkPassword(body.password)
    const cookies = await password({ person, headers, ...params, ...body })
    log.info({}, 'INVITATION_PASSWORD_SET')
    return answer(undefined, cookies)
  })

  serve(app, declineAppInvitation, async ({ person, params, body, headers, log }) => {
    await deps.identity.countInvitationAttempt({ headers, log, step: 'DECLINATION' })
    if (await decline({ person, ...params, ...body })) log.info({}, 'INVITATION_DECLINED')
    return answer(undefined)
  })

  serve(app, acceptAppInvitation, async ({ person, sessionToken, params, body, log }) => {
    const made = await accept({ person, sessionToken, ...params, ...body })
    if (made.accepted) {
      const fields = { companyId: made.company.id, personId: person.id, projectId: made.projectId }
      log.info(fields, 'APP_INVITATION_ACCEPTED')
    }
    return answer({ company: made.company, app: made.app })
  })
}

export function registerProjectRoutes(
  app: FastifyInstance,
  projects: ProjectStore,
  access: AccessDeps,
): void {
  registerAccessRoutes(app, access)
  registerAppInvitationRoutes(app, access)
  serve(app, listProjects, async ({ person, params, query }) =>
    answer(await projects.list({ person, ...params, page: query.page, q: query.q })),
  )

  serve(app, getProject, async ({ person, params }) =>
    answer(await projects.get({ person, ...params })),
  )

  serve(app, createProject, async ({ person, params, body, attemptKey, log }) => {
    const made = await projects.create({ person, ...params, name: body.name, attemptKey })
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
