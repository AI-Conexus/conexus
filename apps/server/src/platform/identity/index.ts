import type { Company, PendingInvitation } from '@conexus/contracts'
import { ROLE_LABELS } from '@conexus/contracts'
import type { Config } from '../../infra/config/config.ts'
import type { Database } from '../../infra/database/database.ts'
import type { FailureLog } from '../../infra/failure.ts'
import type { SendMail } from '../../infra/mail/mail.ts'
import type { MemberProof, OperatorProof } from './admission.ts'
import { admitAppUser, admitOperator, roleOf } from './admission.ts'

export { readsRecords } from './admission.ts'

import { createAuth, libraryCommandOn } from './auth.ts'
import { registerAuthRoute } from './auth-route.ts'
import { companyById } from './companies.ts'
import { registerCompanyRoutes } from './company-routes.ts'
import { createFirstPerson } from './first-person.ts'
import { mailInvitation } from './invitation-mail.ts'
import { lateBinding } from './late-binding.ts'
import type { ReachOf } from './may-use.ts'
import { mayUseOn } from './may-use.ts'
import { holdCompanyRows, lockCompany, memberDoors } from './member-doors.ts'
import type { PersonConversationRelease } from './member-hooks.ts'
import { memberProfileOf } from './member-profile.ts'
import { companyMembersOf, membersAllowed, peopleNamed } from './memberships.ts'
import { companyNicknameOf } from './nickname.ts'
import {
  companyNameOf,
  deleteCompanyOn,
  markCompanyDeleting,
  markedDeleting,
  readOperatedCompanies,
  registerCompanyOn,
  renameCompanyOn,
} from './operated-companies.ts'
import type { PersonWithPassword } from './person-with-password.ts'
import { createPersonWithPasswordOn } from './person-with-password.ts'
import type { ProjectApps } from './project-apps.ts'
import {
  addressOf,
  createSessionReader,
  holdSession,
  liveHubSession,
  personIdOfAddress,
  personNameOf,
} from './session.ts'
import { teamIdsOf, teamsOf } from './teams.ts'

// The library's own configuration, for its tests: nothing routes to its sign-up, so only a direct
// call can prove the sign-up stays closed (criterion 18).
// The row policies' pieces, for the Central's own table and the Hub session's table, and a
// person's name for a historical record.
// The tables themselves leave by `public-schema.ts`, for the foreign keys (code C8).
export type { MemberReadAction } from './actions.ts'
export { createAuth, invitationExpiry } from './auth.ts'
export type { Door } from './door.ts'
export { serveMember } from './door.ts'
export { deliveredOrRefused } from './invitation-mail.ts'
export { INVITATION_PACE } from './invitations.ts'
export type { LakeContainer, LakeReach } from './lake-reach.ts'
export { holding, lakeReachOf, reachesFolder, reachesTable } from './lake-reach.ts'
export type {
  Declared,
  GrantedReach,
  PersonSpeaker,
  ReachOf,
  Speaker,
  TablesRead,
  Target,
} from './may-use.ts'
export { personOf, readsTable, roleOfSpeaker, speakerOf, withinVersion } from './may-use.ts'
export type { PersonConversationRelease } from './member-hooks.ts'
export { passwordLinkText } from './messages.ts'
export { policy } from './policies.ts'
export type { AppInvitationLink, ProjectApps } from './project-apps.ts'
export { roleAllows } from './roles.ts'
export { ADMINISTRATOR, personNameColumn, requesterOf } from './schema.ts'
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
}) {
  const { config, database } = deps
  const late = lateBinding()
  function createPersonWithPassword(input: PersonWithPassword) {
    return createPersonWithPasswordOn(auth)(input)
  }
  const auth = createAuth({
    ...deps,
    apps: late.apps,
    releaseConversations: late.releaseConversations,
    createPerson: () => createPersonWithPassword,
  })
  const libraryCommand = libraryCommandOn(auth, deps.database)
  const readSession = createSessionReader({ auth })
  const uses = mayUseOn({ database, reachOf: late.reachOf })
  return Object.freeze({
    auth,
    readSession,
    firstPerson: createFirstPerson({ auth, database, publicOrigin: config.publicOrigin }),
    // What the Operations Central reaches identity through (code C4), in the caller's transaction.
    ports: Object.freeze({
      libraryCommand,
      lockCompany,
      holdCompanyRows,
      // A member's work on their company, admitted in the transaction that does it (S8).
      ...memberDoors(database),
      // Who uses which operation and table: the role, then the company's grants of data (step C, U3).
      ...uses,
      // The members who build, whom a Projeto is given to (part 2 of access).
      membersAllowed,
      // What a person's access to an app reaches identity through (step 18): the company being
      // deleted refuses them; the role a person holds, if any; names.
      admitAppUser,
      roleOf,
      companyMembersOf,
      peopleNamed,
      teamIdsOf,
      teamsOf,
      addressOf,
      personIdOfAddress,
      admitOperator,
      registerCompany: registerCompanyOn(auth),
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
    // Access reads the company's grants of data, and is made after identity (code C4).
    grantsReadBy: (reachOf: ReachOf) => late.handReach(reachOf),
    // The Builder's release and the Projetos' apps come with the routes: identity exists before
    // either (code C4).
    routes: (
      app: Parameters<typeof registerAuthRoute>[0],
      later: { releaseConversations: PersonConversationRelease; apps: ProjectApps },
    ) => {
      late.hand(later)
      registerAuthRoute(app, { auth, config: deps.config })
      registerCompanyRoutes(app, { ...deps, ...later, auth, libraryCommand })
    },
  })
}
