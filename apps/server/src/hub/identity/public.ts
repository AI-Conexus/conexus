import type { Company, FailureCode, PendingInvitation } from '@conexus/hub-api'
import { ROLE_LABELS } from '@conexus/hub-api'
import { CLIENT_ADDRESS_HEADER } from '../../platform/access.ts'
import type { Config } from '../../platform/config.ts'
import type { Database } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import type { SendMail } from '../../platform/mail.ts'
import type { MemberProof, OperatorProof } from './admission.ts'
import { admitAppUser, admitOperator, allows } from './admission.ts'
import type { Auth } from './auth.ts'
import {
  createAuth,
  INVITATION_DECLINATION_PATH,
  INVITATION_PASSWORD_PATH,
  inLibrary,
  libraryCommandOn,
  refusedReply,
  withRequestLog,
} from './auth.ts'
import {
  companyNameOf,
  deleteCompanyOn,
  markCompanyDeleting,
  markedDeleting,
  readOperatedCompanies,
  registerCompanyOn,
  renameCompanyOn,
} from './clients.ts'
import { registerCompanyRoutes } from './company-routes.ts'
import { companyById } from './companies.ts'
import { createFirstPerson } from './first-person.ts'
import { mailInvitation } from './invitation-mail.ts'
import { createMayUse } from './may-use.ts'
import { lockCompany, memberDoors } from './member-doors.ts'
import { memberProfileOf } from './member-profile.ts'
import type { PersonConversationRelease } from './memberships.ts'
import { companyMembersOf, holdMember, membersAllowed, peopleNamed } from './memberships.ts'
import { companyNicknameOf } from './nickname.ts'
import { createPersonWithPasswordOn } from './person-with-password.ts'
import { companyRoleRows, roleMembers } from './role-rows.ts'
import type { RoleKit } from './roles.ts'
import { rolesFor } from './roles.ts'
import { registerAuthRoute } from './auth-route.ts'
import type { ProjectApps } from './project-apps.ts'
import {
  addressOf,
  createSessionReader,
  holdSession,
  liveHubSession,
  personIdOfAddress,
  personNameOf,
} from './session.ts'

export type { ProjectApps } from './project-apps.ts'
// The library's own configuration, for its tests: nothing routes to its sign-up, so only a direct
// call can prove the sign-up stays closed (criterion 18).
export { createAuth } from './auth.ts'
export type { Declared, PersonSpeaker, Speaker } from './may-use.ts'
export { personOf, roleOfSpeaker, speakerOf, withinVersion } from './may-use.ts'
export type { PersonConversationRelease } from './memberships.ts'
export { passwordLinkText } from './messages.ts'
// The row policies' pieces, for the Central's own table and the Hub session's table, and a
// person's name, for the version that person sent, or a member's, for the request they decided.
// The tables themselves leave by `public-tables.ts`, for the foreign keys (code C8).
export { invitationExpiry } from './auth.ts'
export { deliveredOrRefused } from './invitation-mail.ts'
export { INVITATION_PACE } from './invitations.ts'
export { policy } from './policies.ts'
export type { RoleKit } from './roles.ts'
export { ADMINISTRATOR, memberNameColumn, personNameColumn } from './tables.ts'
export type { MemberProof, OperatorProof }
const FORWARDED = ['origin', CLIENT_ADDRESS_HEADER, 'user-agent', 'cookie']

/** Counts one attempt on `path` against the caller's address; the limit answers `exceeded`. */
export async function countAttempt(
  deps: { auth: Auth; config: Config },
  input: { headers: Headers; log: FailureLog; path: string; exceeded: FailureCode },
): Promise<void> {
  const sent = new Headers({ 'content-type': 'application/json' })
  for (const name of FORWARDED) {
    const value = input.headers.get(name)
    if (value !== null) sent.set(name, value)
  }
  const request = new Request(`${deps.config.publicOrigin}/api/auth${input.path}`, {
    method: 'POST',
    headers: sent,
    body: '{}',
  })
  const reply = await withRequestLog(input.log, () => inLibrary(() => deps.auth.handler(request)))
  if (!reply.ok) throw await refusedReply(reply, { 429: input.exceeded })
}

/** The port an invitation's password and declination count through: past the limit, 429 (S29). */
function invitationAttemptCounter(deps: { auth: Auth; config: Config }) {
  return (input: { headers: Headers; log: FailureLog; step: 'PASSWORD' | 'DECLINATION' }) =>
    countAttempt(deps, {
      headers: input.headers,
      log: input.log,
      path: input.step === 'PASSWORD' ? INVITATION_PASSWORD_PATH : INVITATION_DECLINATION_PATH,
      exceeded: 'SIGN_IN_ATTEMPTS_EXCEEDED',
    })
}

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
  const { config, database, sendMail } = deps
  const roles = rolesFor(deps.kit)
  const auth = createAuth({ ...deps, roles })
  const libraryCommand = libraryCommandOn(auth, deps.database)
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
      ...memberDoors(database, libraryCommand),
      allows,
      companyRoleRows,
      roleMembers,
      ...createMayUse(auth, deps.database, roles),
      // Who a request to publish tells, the members who decide it, and its asker held while it
      // is decided (step 24.3.4).
      membersAllowed,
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
      // their password, the e-mail, the counted attempts, the company's name and a held session.
      createPersonWithPassword: createPersonWithPasswordOn(auth),
      mailInvitation: (input: Parameters<typeof mailInvitation>[1]) => mailInvitation(deps, input),
      countInvitationAttempt: invitationAttemptCounter({ auth, config }),
      companyOf: companyById,
      holdSession,
    }),
    // The Builder's release and the Projetos' apps come with the routes: identity exists before
    // either (code C4).
    routes: (
      app: Parameters<typeof registerAuthRoute>[0],
      later: { releaseConversations: PersonConversationRelease; apps: ProjectApps },
    ) => {
      registerAuthRoute(app, { auth, config: deps.config })
      registerCompanyRoutes(app, { ...deps, ...later, auth, libraryCommand, roles })
    },
  })
}
