import type { Company, PendingInvitation } from '@conexus/hub-api'
import { ROLE_LABELS } from '@conexus/hub-api'
import type { Config } from '../../platform/config.ts'
import type { Database } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { Failure } from '../../platform/failure.ts'
import type { SendMail } from '../../platform/mail.ts'
import type { MemberProof, OperatorProof } from './admission.ts'
import { admitAppUser, admitOperator } from './admission.ts'
import { createAuth, libraryCommandOn } from './auth.ts'
import { registerAuthRoute } from './auth-route.ts'
import {
  companyNameOf,
  deleteCompanyOn,
  markCompanyDeleting,
  markedDeleting,
  readOperatedCompanies,
  registerCompanyOn,
  renameCompanyOn,
} from './clients.ts'
import { companyById } from './companies.ts'
import { registerCompanyRoutes } from './company-routes.ts'
import { createFirstPerson } from './first-person.ts'
import { mailInvitation } from './invitation-mail.ts'
import { createMayUse } from './may-use.ts'
import { lockCompany, memberDoors } from './member-doors.ts'
import type { PersonConversationRelease } from './member-hooks.ts'
import { memberProfileOf } from './member-profile.ts'
import { companyMembersOf, holdMember, membersAllowedBy, peopleNamed } from './memberships.ts'
import { companyNicknameOf } from './nickname.ts'
import { permitsOn } from './permits.ts'
import type { PersonWithPassword } from './person-with-password.ts'
import { createPersonWithPasswordOn } from './person-with-password.ts'
import type { ProjectApps } from './project-apps.ts'
import { companyRoleRows, roleMembers } from './role-rows.ts'
import type { RoleKit } from './roles.ts'
import { rolesFor } from './roles.ts'
import {
  addressOf,
  createSessionReader,
  holdSession,
  liveHubSession,
  personIdOfAddress,
  personNameOf,
} from './session.ts'

// The library's own configuration, for its tests: nothing routes to its sign-up, so only a direct
// call can prove the sign-up stays closed (criterion 18).
// The row policies' pieces, for the Central's own table and the Hub session's table, and a
// person's name, for the version that person sent, or a member's, for the request they decided.
// The tables themselves leave by `public-tables.ts`, for the foreign keys (code C8).
export { createAuth, invitationExpiry } from './auth.ts'
export { deliveredOrRefused } from './invitation-mail.ts'
export { INVITATION_PACE } from './invitations.ts'
export type { Declared, PersonSpeaker, Speaker } from './may-use.ts'
export { personOf, roleOfSpeaker, speakerOf, withinVersion } from './may-use.ts'
export type { PersonConversationRelease } from './member-hooks.ts'
export { passwordLinkText } from './messages.ts'
export { policy } from './policies.ts'
export type { AppInvitationLink, ProjectApps } from './project-apps.ts'
export type { RoleKit } from './roles.ts'
export { ADMINISTRATOR, memberNameColumn } from './tables.ts'
export type { MemberProof, OperatorProof }

/** The port an invitation's password and declination count through: past the limit, 429 (S29). */
export type Identity = ReturnType<typeof createIdentity>
export type IdentityPorts = Identity['ports']

/** The first owner's invitation, from Conexus, after the commit (step 4.1's E3). */
function ownerMailer(deps: { config: Config; database: Database; sendMail: SendMail }) {
  return (input: {
    admitted: OperatorProof
    company: Company
    invitation: PendingInvitation
    signal: AbortSignal
  }) =>
    mailInvitation(deps, {
      scope: {
        kind: 'OPERATOR',
        personId: input.admitted.personId,
        companyId: input.company.id,
      },
      invitation: input.invitation,
      gives: { kind: 'COMPANY', roleLabel: ROLE_LABELS.owner },
      companyName: input.company.name,
      inviter: { kind: 'CONEXUS', firstOwner: true },
      link: `${deps.config.publicOrigin}/invitations/${input.invitation.id}`,
      signal: input.signal,
    })
}

export function createIdentity(deps: {
  database: Database
  config: Config
  log: FailureLog
  sendMail: SendMail
  kit: RoleKit
}) {
  const { config, database } = deps
  const roles = rolesFor(deps.kit)
  // Projects is made after identity; the library asks for it only when a request does.
  let handed: ProjectApps | undefined
  const apps = () => {
    if (handed === undefined)
      throw new Failure('INTERNAL_UNEXPECTED', { details: { reason: 'no apps' } })
    return handed
  }
  let releasing: PersonConversationRelease | undefined
  const releaseConversations: PersonConversationRelease = (scope) => {
    if (releasing === undefined)
      throw new Failure('INTERNAL_UNEXPECTED', { details: { reason: 'no release' } })
    return releasing(scope)
  }
  // The invitation's password route needs the auth it is part of, which exists only after it.
  const createPersonWithPassword = (input: PersonWithPassword) =>
    createPersonWithPasswordOn(auth)(input)
  const auth = createAuth({
    ...deps,
    roles,
    apps,
    releaseConversations: () => releaseConversations,
    createPerson: () => createPersonWithPassword,
  })
  const libraryCommand = libraryCommandOn(auth, deps.database)
  const permits = permitsOn(auth, roles)
  const readSession = createSessionReader({ auth })
  return Object.freeze({
    auth,
    readSession,
    firstPerson: createFirstPerson({ auth, database, publicOrigin: config.publicOrigin }),
    // What the Operations Central reaches identity through (code C4), in the caller's transaction.
    ports: Object.freeze({
      libraryCommand,
      lockCompany,
      // A member's work on their company, admitted in the transaction that does it (S8).
      ...memberDoors(database, permits),
      permits,
      companyRoleRows,
      roleMembers,
      ...createMayUse(database, permits),
      // Who a request to publish tells, the members who decide it, and its asker held while it
      // is decided (step 24.3.4).
      membersAllowed: membersAllowedBy(permits),
      holdMember,
      // What a person's access to an app reaches identity through (step 18): the company being
      // deleted refuses them; the members, who use every app; names; the app's invitations.
      admitAppUser,
      companyMembersOf,
      peopleNamed,
      addressOf,
      personIdOfAddress,
      admitOperator,
      registerCompany: registerCompanyOn(auth, roles),
      renameCompany: renameCompanyOn(auth),
      markCompanyDeleting,
      markedDeleting,
      companyNameOf,
      deleteCompany: deleteCompanyOn(auth),
      readOperatedCompanies,
      companyNicknameOf,
      liveHubSession,
      personNameOf,
      memberProfileOf,
      mailOwnerInvitation: ownerMailer(deps),
      // What the invitation to an app, which Projects owns, asks of identity: the person made with
      // their password, the e-mail, the company's name and a held session.
      createPersonWithPassword,
      mailInvitation: (input: Parameters<typeof mailInvitation>[1]) => mailInvitation(deps, input),
      companyOf: companyById,
      holdSession,
    }),
    // The Builder's release and the Projetos' apps come with the routes: identity exists before
    // either (code C4).
    routes: (
      app: Parameters<typeof registerAuthRoute>[0],
      later: { releaseConversations: PersonConversationRelease; apps: ProjectApps },
    ) => {
      handed = later.apps
      releasing = later.releaseConversations
      registerAuthRoute(app, { auth, config: deps.config })
      registerCompanyRoutes(app, { ...deps, ...later, auth, libraryCommand, permits })
    },
  })
}
