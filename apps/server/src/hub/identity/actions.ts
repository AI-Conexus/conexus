import type { Asked } from './roles.ts'

const INVITE = { invitation: ['create'] } as const
const REMOVE = { member: ['delete'] } as const
const CHANGE_ROLE = { member: ['update'] } as const
const CREATE_PROJECT = { project: ['create'] } as const
const DELETE_PROJECT = { project: ['delete'] } as const
const CHOOSE_NICKNAME = { company: ['nickname'] } as const
const MANAGE_MODEL_ACCOUNTS = { modelAccount: ['manage'] } as const
const MANAGE_APP_ACCESS = { appAccess: ['manage'] } as const
const MANAGE_CONNECTIONS = { connection: ['manage'] } as const
const PUBLISH_APP = { app: ['publish'] } as const
const VIEW_APP_DATA = { app: ['viewData'] } as const
const MANAGE_AGENTS = { agent: ['manage'] } as const
const PUBLISH_AGENT = { agent: ['publish'] } as const
const MANAGE_AUTOMATIONS = { automation: ['manage'] } as const
const MANAGE_COPIES = { copy: ['manage'] } as const
const ASK_ASSISTANT = { assistant: ['ask'] } as const
const MANAGE_COMPANY_MEMORY = { companyMemory: ['manage'] } as const
const REQUEST_PUBLISH = { request: ['create'] } as const
const DECIDE_REQUEST = { request: ['decide'] } as const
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
  readProjects: { by: 'MEMBER', statement: undefined, locks: false },
  createProject: { by: 'MEMBER', statement: CREATE_PROJECT, locks: true },
  deleteProject: { by: 'MEMBER', statement: DELETE_PROJECT, locks: true },
  chooseNickname: { by: 'MEMBER', statement: CHOOSE_NICKNAME, locks: true },
  // Every member who converses with the Builder lists the Projeto's versions (step 17, C2 and E1);
  // an owner, an administrator or a developer publishes any kept one (step 24.3.4). Listing reads
  // in a read-only transaction, which cannot hold the member's row; publishing holds it until it
  // commits.
  readAppVersions: { by: 'MEMBER', statement: undefined, locks: false },
  publishAppVersion: { by: 'MEMBER', statement: PUBLISH_APP, locks: true },
  // An owner, an administrator or a developer reads the tables and rows of the Projeto's app
  // (capacity 1, "O banco do app"); a read holds no row.
  viewAppData: { by: 'MEMBER', statement: VIEW_APP_DATA, locks: false },
  // Withdrawing needs only the membership; `cancel` checks the person is the asker.
  requestPublish: { by: 'MEMBER', statement: REQUEST_PUBLISH, locks: true },
  cancelRequest: { by: 'MEMBER', statement: undefined, locks: true },
  decideRequest: { by: 'MEMBER', statement: DECIDE_REQUEST, locks: true },
  // Who decides the requests gives a published app someone to answer for it (step C, U4).
  reassignApp: { by: 'MEMBER', statement: DECIDE_REQUEST, locks: true },
  // Every member's Builder turn sends its version to the Projeto's one app (step 14.1, X1).
  sendBuilderVersion: { by: 'MEMBER', statement: undefined, locks: true },
  // Every member reads the company's model accounts and links, orders and removes their own; only
  // an owner or an administrator changes the company's (step 11, D4).
  readModelAccounts: { by: 'MEMBER', statement: undefined, locks: false },
  manageOwnModelAccounts: { by: 'MEMBER', statement: undefined, locks: true },
  manageModelAccounts: { by: 'MEMBER', statement: MANAGE_MODEL_ACCOUNTS, locks: true },
  // Every member converses in the company's Projetos, each conversation their own (step 12, D1 A).
  useConversations: { by: 'MEMBER', statement: undefined, locks: false },
  // Every member reads the files of the Projeto's saved versions (step 13).
  readProjectSource: { by: 'MEMBER', statement: undefined, locks: false },
  // Every member reads who uses the company's apps; only an owner or an administrator gives and
  // takes that access (step 18, B and B2). The operator does not manage a client's apps (S11).
  readAppAccess: { by: 'MEMBER', statement: undefined, locks: false },
  manageAppAccess: { by: 'MEMBER', statement: MANAGE_APP_ACCESS, locks: true },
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
  // The company's memory and instructions are an owner's or an administrator's, as every write that
  // holds for the whole company (alignment of the Assistant, U9); every member reads them. They live
  // in Mastra's store, admitted in a read-only transaction, which cannot hold the role.
  manageCompanyMemory: { by: 'MEMBER', statement: MANAGE_COMPANY_MEMORY, locks: false },
  // A Projeto's agents and the company's tools are an owner's, an administrator's or a developer's
  // (step 24.3, 3.A, and 24.3.4): reading holds no row, a change holds the role until it commits.
  readAgents: { by: 'MEMBER', statement: MANAGE_AGENTS, locks: false },
  manageAgents: { by: 'MEMBER', statement: MANAGE_AGENTS, locks: true },
  publishAgent: { by: 'MEMBER', statement: PUBLISH_AGENT, locks: true },
  // The same three create, change and remove automations (step 24.3.4, C1). They live in Mastra's
  // schedules and are admitted in a read-only transaction, which cannot hold the role.
  manageAutomations: { by: 'MEMBER', statement: MANAGE_AUTOMATIONS, locks: false },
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
  readTreatment: { by: 'MEMBER', statement: PROPOSE_TREATMENT, locks: false },
  proposeTreatment: { by: 'MEMBER', statement: PROPOSE_TREATMENT, locks: true },
  approveTreatment: { by: 'MEMBER', statement: APPROVE_TREATMENT, locks: true },
  readMembers: { by: 'COMPANY', statement: undefined, locks: false },
  readInvitations: { by: 'COMPANY', statement: INVITE, locks: false },
  invite: { by: 'COMPANY', statement: INVITE, locks: true },
  removeMember: { by: 'COMPANY', statement: REMOVE, locks: true },
  changeRole: { by: 'COMPANY', statement: CHANGE_ROLE, locks: true },
  operateClients: { by: 'OPERATOR', locks: false },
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
