import type { Asked } from './roles.ts'

const INVITE = { invitation: ['create'] } as const
const REMOVE = { member: ['delete'] } as const
const CHANGE_ROLE = { member: ['update'] } as const
const CREATE_PROJECT = { project: ['create'] } as const
const READ_PROJECT = { project: ['read'] } as const
const DELETE_PROJECT = { project: ['delete'] } as const
const CHOOSE_NICKNAME = { company: ['nickname'] } as const
const MANAGE_MODEL_ACCOUNTS = { modelAccount: ['manage'] } as const
const MANAGE_APP_ACCESS = { appAccess: ['manage'] } as const
const MANAGE_CONNECTIONS = { connection: ['manage'] } as const
const PUBLISH_APP = { app: ['publish'] } as const
const VIEW_APP_DATA = { app: ['viewData'] } as const
const MANAGE_COPIES = { copy: ['manage'] } as const
const ASK_ASSISTANT = { assistant: ['ask'] } as const
const READ_DATA_READS = { dataRead: ['read'] } as const
const READ_ADMIN_ENTRIES = { audit: ['read'] } as const
const MANAGE_TEAMS = { team: ['create'] } as const
const MANAGE_NETWORK = { network: ['manage'] } as const
const OPEN_CONVERSATION_NETWORK = { network: ['open'] } as const
const OPEN_ALL_NETWORK = { network: ['openAll'] } as const
const PROPOSE_TREATMENT = { treatment: ['propose'] } as const
const APPROVE_TREATMENT = { treatment: ['approve'] } as const
export type ActionRule = {
  by: 'MEMBER' | 'COMPANY' | 'OPERATOR'
  locks: boolean
  statement?: Asked
}

/**
 * Each action, who takes it and what it needs (security S6). A member's needs the statement the
 * role must hold (`roleAllows`), and none needs only the membership. The operator's
 * is a fact of the person, not a company role (S11). A `COMPANY` action also admits the operator on
 * that company, with or without a member, as `COMPANY_OPERATOR`: it invites only with
 * `OPERATOR_INVITES_AS`, and acts on any member. `locks` holds the
 * rows that decided until the write commits (S8).
 */
export const ACTIONS = {
  readCompany: { by: 'MEMBER', statement: undefined, locks: false },
  // Who enters a Projeto: its role reads one, and `projectAccess` asks whether this one is theirs
  // (part 2 of access).
  readProjects: { by: 'MEMBER', statement: READ_PROJECT, locks: false },
  createProject: { by: 'MEMBER', statement: CREATE_PROJECT, locks: true },
  deleteProject: { by: 'MEMBER', statement: DELETE_PROJECT, locks: true },
  // Who is in a Projeto may be given it; who created it, an owner or an administrator gives and
  // takes it (part 2 of access, F1), holding the role and the row until the change commits.
  shareProject: { by: 'MEMBER', statement: READ_PROJECT, locks: true },
  chooseNickname: { by: 'MEMBER', statement: CHOOSE_NICKNAME, locks: true },
  // Who is in the Projeto lists its versions (step 17, C2 and E1); an owner, an administrator or a
  // developer publishes any kept one (step 24.3.4). Listing reads in a read-only transaction, which
  // cannot hold the member's row; publishing holds it until it commits.
  readAppVersions: { by: 'MEMBER', statement: READ_PROJECT, locks: false },
  publishAppVersion: { by: 'MEMBER', statement: PUBLISH_APP, locks: true },
  // An owner, an administrator or a developer reads the tables and rows of the Projeto's app
  // (capacity 1, "O banco do app"); a read holds no row.
  viewAppData: { by: 'MEMBER', statement: VIEW_APP_DATA, locks: false },
  // The Builder turn of who is in the Projeto sends its version to the Projeto's one app (step
  // 14.1, X1).
  sendBuilderVersion: { by: 'MEMBER', statement: READ_PROJECT, locks: true },
  // Every member reads the company's model accounts and links, orders and removes their own; only
  // an owner or an administrator changes the company's (step 11, D4).
  readModelAccounts: { by: 'MEMBER', statement: undefined, locks: false },
  manageOwnModelAccounts: { by: 'MEMBER', statement: undefined, locks: true },
  manageModelAccounts: { by: 'MEMBER', statement: MANAGE_MODEL_ACCOUNTS, locks: true },
  // Every member holds this action: the model accounts and the bell admit by it, and a
  // conversation's Projeto is asked of `projectAccess` (step 12, D1 A; part 2 of access).
  useConversations: { by: 'MEMBER', statement: undefined, locks: false },
  // Who is in a Projeto reads and changes the list of its app, `projectAccess` asking whether this
  // one is theirs. Only an owner or an administrator reads who from outside uses the company's
  // apps (part 2 of access, F6) and takes a person from all of them. The operator does not manage a
  // client's apps (S11).
  readAppAccess: { by: 'MEMBER', statement: READ_PROJECT, locks: false },
  manageAppAccess: { by: 'MEMBER', statement: READ_PROJECT, locks: true },
  readCompanyAppAccess: { by: 'MEMBER', statement: MANAGE_APP_ACCESS, locks: false },
  manageCompanyAppAccess: { by: 'MEMBER', statement: MANAGE_APP_ACCESS, locks: true },
  // Every member reads the company's connections; only an owner or an administrator links, tests
  // and removes one (step 19, D).
  readConnections: { by: 'MEMBER', statement: undefined, locks: false },
  manageConnections: { by: 'MEMBER', statement: MANAGE_CONNECTIONS, locks: true },
  // Who uses which connection, tool and table is an owner's or an administrator's, as the
  // connections are (card of step C, U3): a read holds no row, a change holds the role.
  readDataGrants: { by: 'MEMBER', statement: MANAGE_CONNECTIONS, locks: false },
  manageDataGrants: { by: 'MEMBER', statement: MANAGE_CONNECTIONS, locks: true },
  // Every member asks the Assistant (step 24.3.4, "5"). Reading holds no row.
  askAssistant: { by: 'MEMBER', statement: ASK_ASSISTANT, locks: false },
  // The company's copies are an owner's or an administrator's (founder, 2026-11-16: "1.").
  manageCopies: { by: 'MEMBER', statement: MANAGE_COPIES, locks: true },
  // The Registro de dados, every member's reads, is the owner's and the administrator's (founder,
  // 2026-11-21, D1 (a)); a read holds no row.
  readDataReads: { by: 'MEMBER', statement: READ_DATA_READS, locks: false },
  // Every member reads the company's groups and who is in them. Who writes one is the library's
  // rule over the role's `team` statement, which `manageTeams` answers to the screen.
  readTeams: { by: 'MEMBER', statement: undefined, locks: false },
  manageTeams: { by: 'MEMBER', statement: MANAGE_TEAMS, locks: false },
  // The administration record, who changed people, access, connections and publication, is the
  // owner's alone (card of step C, F7); a read holds no row.
  readAdminEntries: { by: 'MEMBER', statement: READ_ADMIN_ENTRIES, locks: false },
  readNetwork: { by: 'MEMBER', statement: undefined, locks: false },
  manageNetwork: { by: 'MEMBER', statement: MANAGE_NETWORK, locks: true },
  openConversationNetwork: { by: 'MEMBER', statement: OPEN_CONVERSATION_NETWORK, locks: true },
  openAllNetwork: { by: 'MEMBER', statement: OPEN_ALL_NETWORK, locks: true },
  // Every member keeps saved queries and writes or deletes only their own; the row policies of
  // `saved-queries/schema.ts` also let the company read those marked shared, and the list the
  // service gives only to members who read some lake table (founder, 2026-12-12, decision 1 D and
  // "2: B").
  readSavedQueries: { by: 'MEMBER', statement: undefined, locks: false },
  keepSavedQueries: { by: 'MEMBER', statement: undefined, locks: true },
  // Every member reads the queries they ran at the Consultas screen, and only theirs (founder,
  // 2026-12-13, L8); the whole Registro stays the owner's and the administrator's.
  readOwnQueries: { by: 'MEMBER', statement: undefined, locks: false },
  readTreatment: { by: 'MEMBER', statement: PROPOSE_TREATMENT, locks: false },
  proposeTreatment: { by: 'MEMBER', statement: PROPOSE_TREATMENT, locks: true },
  approveTreatment: { by: 'MEMBER', statement: APPROVE_TREATMENT, locks: true },
  readMembers: { by: 'COMPANY', statement: undefined, locks: false },
  readInvitations: { by: 'COMPANY', statement: INVITE, locks: false },
  invite: { by: 'COMPANY', statement: INVITE, locks: true },
  removeMember: { by: 'COMPANY', statement: REMOVE, locks: true },
  changeRole: { by: 'COMPANY', statement: CHANGE_ROLE, locks: true },
  operateClients: { by: 'OPERATOR', locks: false },
  operateLab: { by: 'OPERATOR', locks: false },
  registerClient: { by: 'OPERATOR', locks: true },
  correctClient: { by: 'OPERATOR', locks: true },
  deleteClient: { by: 'OPERATOR', locks: true },
  // The client's data lake: only the operator creates and deletes it (decision A).
  createClientLake: { by: 'OPERATOR', locks: true },
  deleteClientLake: { by: 'OPERATOR', locks: true },
  setAccountKinds: { by: 'OPERATOR', locks: true },
} as const satisfies Record<string, ActionRule>

type Action = keyof typeof ACTIONS
type ActionBy<By extends ActionRule['by']> = {
  [A in Action]: (typeof ACTIONS)[A]['by'] extends By ? A : never
}[Action]
export type MemberAction = ActionBy<'MEMBER'>
/** A member action that holds no row, the only kind a read-only transaction can admit. */
export type MemberReadAction = {
  [A in MemberAction]: (typeof ACTIONS)[A]['locks'] extends false ? A : never
}[MemberAction]
export type CompanyAction = ActionBy<'COMPANY'>
export type InstallationAction = ActionBy<'OPERATOR'>
