import {
  acceptInvitation,
  cancelInvitation,
  changeMemberRole,
  createInvitation,
  createInvitationPassword,
  createRole,
  declineInvitation,
  deleteRole,
  getCompany,
  getInvitation,
  listCompanies,
  listInvitations,
  listMembers,
  listRoles,
  removeMember,
  renewInvitation,
  setCompanyNickname,
  setMemberProfile,
  updateRole,
} from '@conexus/hub-api'
import type { InvitationId } from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import type { Config } from '../../platform/config.ts'
import type { Database } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { answer, serve } from '../../platform/http.ts'
import type { SendMail } from '../../platform/mail.ts'
import type { Auth, LibraryCommand } from './auth.ts'
import { readCompany, readMemberships } from './companies.ts'
import {
  createRoleCommand,
  deleteRoleCommand,
  listRolesCommand,
  updateRoleCommand,
} from './company-roles.ts'
import { createInvitationCommand } from './invitation-create.ts'
import { deliveredOrRefused, mailInvitation } from './invitation-mail.ts'
import { cancelInvitationCommand, renewInvitationCommand } from './invitation-management.ts'
import { readInvitations, readReceived } from './invitation-reads.ts'
import { companyScope, pendingOf } from './invitations.ts'
import { createMayUse } from './may-use.ts'
import { writeMemberProfile } from './member-profile.ts'
import type { PersonConversationRelease } from './memberships.ts'
import { changeMemberRoleCommand, readMembers, removeMemberCommand } from './memberships.ts'
import { chooseNickname } from './nickname.ts'
import type { ProjectApps } from './project-apps.ts'
import type { RoleSet } from './roles.ts'

type Deps = {
  auth: Auth
  libraryCommand: LibraryCommand
  database: Database
  config: Config
  sendMail: SendMail
  releaseConversations: PersonConversationRelease
  apps: ProjectApps
  roles: RoleSet
}

function registerReads(app: FastifyInstance, deps: Deps): void {
  const { database } = deps
  const mayUse = createMayUse(deps.auth, database, deps.roles)
  serve(app, listCompanies, async ({ person, query }) =>
    answer(await readMemberships(database, person.id, query.page)),
  )

  serve(app, getCompany, async ({ person, params }) => {
    const { appsDomain } = deps.config
    return answer(
      await readCompany(
        database,
        { personId: person.id, ...params, appsDomain },
        mayUse.mayPublishUnattended,
      ),
    )
  })

  serve(app, listMembers, async ({ person, params, query }) =>
    answer(await readMembers(database, { personId: person.id, ...params }, query.page)),
  )

  // The Central's: a member lists the company's invitations through the library (U4).
  serve(app, listInvitations, async ({ person, params, query }) =>
    answer(await readInvitations(database, { personId: person.id, ...params }, query.page)),
  )

  // Each link names one invitation, to the company or to an app; Projects owns the app's.
  serve(app, getInvitation, async ({ person, params }) => {
    const { invitationId } = params
    const invitation = (await deps.apps.link.owns(invitationId))
      ? await deps.apps.link.read({ person, invitationId })
      : await readReceived(database, person, invitationId)
    return answer({ invitation })
  })
}

/**
 * The Central's owner invitation: the e-mail leaves after the commit, a refused one answers its
 * failure, and the rows stay. A member invites through the library's own endpoint (U4).
 */
function registerWrites(app: FastifyInstance, deps: Deps): void {
  const origin = deps.config.publicOrigin
  const invite = createInvitationCommand(deps)

  serve(app, createInvitation, async ({ person, params, body, attemptKey, log, signal }) => {
    const made = await invite({ person, ...params, ...body, attemptKey })
    const invitation = pendingOf(made.row)
    // The address's open app invitations give way to the company's, a member using every app.
    for (const projectId of made.canceled) {
      log.info({ companyId: params.companyId, projectId }, 'INVITATION_CANCELED')
    }
    if (made.created) {
      log.info({ companyId: params.companyId }, 'INVITATION_CREATED')
    }
    if (made.mail !== undefined) {
      const scope = companyScope({ person, ...params })
      const link = `${origin}/invitations/${invitation.id}`
      const mail = { scope, invitation: made.mail.sent, ...made.mail, link, signal }
      deliveredOrRefused(await mailInvitation(deps, mail))
    }
    return answer({ invitation })
  })

  serve(app, setCompanyNickname, async ({ person, params, body, log }) => {
    const { appsDomain } = deps.config
    const made = await chooseNickname(deps.database, { person, ...params, ...body, appsDomain })
    if (made.chosen) log.info({ companyId: params.companyId }, 'COMPANY_NICKNAME_CHOSEN')
    return answer({ company: made.company })
  })
}

/** The ten a minute a link's password or declination allowed, per address and per route. */
const APP_LINK_LIMIT = { max: 10, timeWindow: '1 minute' } as const

/**
 * The link of an invitation to an app, which Projects owns, answers at the same addresses as the
 * company's link: a company's invitation is the library's (U4), so an id Projects does not own is
 * not found here. The password and the declination each count per address.
 */
function registerAppLink(app: FastifyInstance, deps: Deps): void {
  const { link } = deps.apps
  async function owned(invitationId: InvitationId) {
    if (!(await link.owns(invitationId))) throw new Failure('NOT_FOUND')
  }

  app.register(async (scope) => {
    scope.addHook('onRequest', scope.rateLimit(APP_LINK_LIMIT))
    serve(scope, createInvitationPassword, async ({ person, params, body, headers, log }) => {
      await owned(params.invitationId)
      const cookies = await link.createPassword({ person, headers, ...params, ...body })
      log.info({}, 'INVITATION_PASSWORD_CREATED')
      return answer(undefined, cookies)
    })
  })

  app.register(async (scope) => {
    scope.addHook('onRequest', scope.rateLimit(APP_LINK_LIMIT))
    serve(scope, declineInvitation, async ({ person, params, body, log }) => {
      await owned(params.invitationId)
      if (await link.decline({ person, ...params, ...body })) log.info({}, 'INVITATION_DECLINED')
      return answer(undefined)
    })
  })

  serve(app, acceptInvitation, async ({ person, sessionToken, params, body, log }) => {
    await owned(params.invitationId)
    const made = await link.accept({ person, sessionToken, ...params, ...body })
    const fields = { companyId: made.company.id, personId: person.id, projectId: made.projectId }
    if (made.accepted) log.info(fields, 'APP_INVITATION_ACCEPTED')
    return answer({ company: made.company, app: made.app })
  })
}

/** The Central's: a member cancels and resends through the library (U4). */
function registerManagement(app: FastifyInstance, deps: Deps): void {
  const cancel = cancelInvitationCommand(deps)
  const renew = renewInvitationCommand(deps)
  serve(app, cancelInvitation, async ({ person, sessionToken, params, body, log }) => {
    if (await cancel({ person, sessionToken, ...params, ...body }))
      log.info({ companyId: params.companyId }, 'INVITATION_CANCELED')
    return answer(undefined)
  })
  serve(app, renewInvitation, async ({ person, sessionToken, params, body, signal, log }) => {
    const result = await renew({ person, sessionToken, ...params, ...body })
    log.info({ companyId: params.companyId }, 'INVITATION_RENEWED')
    const link = `${deps.config.publicOrigin}/invitations/${result.invitation.id}`
    const scope = companyScope({ person, ...params })
    const gives = { kind: 'COMPANY', roleLabel: result.roleLabel } as const
    deliveredOrRefused(await mailInvitation(deps, { scope, ...result, gives, link, signal }))
    return answer({ invitation: result.invitation })
  })
}

/** A change of people names who acted and on whom, by ids and the role, never by name (S41). */
function registerMemberships(app: FastifyInstance, deps: Deps): void {
  const remove = removeMemberCommand(deps)
  const change = changeMemberRoleCommand(deps)
  serve(app, removeMember, async ({ person, params, log }) => {
    const role = await remove({ person, ...params })
    if (role !== undefined) log.info({ ...params, by: person.id, role }, 'MEMBER_REMOVED')
    return answer(undefined)
  })
  serve(app, changeMemberRole, async ({ person, params, body, log }) => {
    const changed = await change({ person, ...params, ...body })
    const fields = { ...params, by: person.id, from: body.from, role: changed.role }
    if (body.role !== body.from) log.info(fields, 'MEMBER_ROLE_CHANGED')
    return answer({ member: changed })
  })
  serve(app, setMemberProfile, async ({ person, params, body, log }) => {
    const written = await writeMemberProfile(deps.database, { person, ...params, ...body })
    log.info({ ...params, by: person.id }, 'MEMBER_PROFILE_SET')
    return answer({ member: written })
  })
}

/** A role's change names who acted and on which role, never the operations it holds (S41). */
function registerRoles(app: FastifyInstance, deps: Deps): void {
  const list = listRolesCommand(deps)
  const create = createRoleCommand(deps)
  const update = updateRoleCommand(deps)
  const remove = deleteRoleCommand(deps)
  serve(app, listRoles, async ({ person, headers, params }) =>
    answer({ roles: await list({ person, headers, ...params }) }),
  )
  serve(app, createRole, async ({ person, headers, params, body, attemptKey, log }) => {
    const made = await create({ person, headers, ...params, body, attemptKey })
    if (made.created) log.info({ ...params, role: made.role.role, by: person.id }, 'ROLE_CREATED')
    return answer({ role: made.role })
  })
  serve(app, updateRole, async ({ person, headers, params, body, log }) => {
    const { role, ...company } = params
    const changed = await update({ person, headers, ...company, role, body })
    log.info(
      {
        ...params,
        by: person.id,
        added: changed.actions.added.join(),
        removed: changed.actions.removed.join(),
      },
      'ROLE_UPDATED',
    )
    return answer({ role: changed.role })
  })
  serve(app, deleteRole, async ({ person, headers, params, log }) => {
    await remove({ person, headers, log, ...params })
    log.info({ ...params, by: person.id }, 'ROLE_DELETED')
    return answer(undefined)
  })
}

export function registerCompanyRoutes(app: FastifyInstance, deps: Deps): void {
  registerReads(app, deps)
  registerWrites(app, deps)
  registerAppLink(app, deps)
  registerManagement(app, deps)
  registerMemberships(app, deps)
  registerRoles(app, deps)
}
