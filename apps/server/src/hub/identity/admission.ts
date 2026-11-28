import type { CompanyId, Email, PersonId } from '@conexus/hub-api'
import { fixedNameOf, fixedRole, OPERATOR_INVITES_AS, Role } from '@conexus/hub-api'
import { and, eq } from 'drizzle-orm'
import type { CommandTx, Database, ReadTx } from '../../platform/database.ts'
import { memberScope } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { storedAddress } from './auth.ts'
import { roleNamesOf } from './role-rows.ts'
import { COMPANY_ROLES } from './roles.ts'
import { company, member, user } from './tables.ts'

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
const PROFILE_OF_ANOTHER = 'o cargo e a área de outra pessoa'
const MANAGE_ROLES = { ac: ['create', 'update', 'delete'] } as const
const READ_DATA_READS = { dataRead: ['read'] } as const
const MANAGE_NETWORK = { network: ['manage'] } as const
const OPEN_CONVERSATION_NETWORK = { network: ['open'] } as const
const OPEN_ALL_NETWORK = { network: ['openAll'] } as const
const PROPOSE_TREATMENT = { treatment: ['propose'] } as const
const APPROVE_TREATMENT = { treatment: ['approve'] } as const
type ActionRule = {
  by: 'MEMBER' | 'COMPANY' | 'OPERATOR'
  locks: boolean
  statement?: Parameters<(typeof COMPANY_ROLES)['member']['authorize']>[0]
}

/**
 * Each action, who takes it and what it needs (security S6). A member's needs the statement the
 * plugin's role must allow, and none needs only the membership. The operator's is a fact of the
 * person, not a company role (S11). A `COMPANY` action also admits the operator on that company,
 * with or without a member, as `COMPANY_OPERATOR`: it invites only with `OPERATOR_INVITES_AS`,
 * and the rank table decides what it may do to a member. `locks` holds the row that decided until
 * the write commits (S8).
 */
const ACTIONS = {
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
  // Creating, changing and deleting the company's roles is the owner's and the administrator's
  // (step Papéis da empresa, U1); the library's own routes then check the same statements.
  manageRoles: { by: 'MEMBER', statement: MANAGE_ROLES, locks: true },
  // The Registro de dados, every member's reads, is the owner's and the administrator's (founder,
  // 2026-11-21, D1 (a)); a read holds no row.
  readDataReads: { by: 'MEMBER', statement: READ_DATA_READS, locks: false },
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
  leaveCompany: { by: 'COMPANY', statement: undefined, locks: true },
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
type MemberReadAction = {
  [A in MemberAction]: (typeof ACTIONS)[A]['locks'] extends false ? A : never
}[MemberAction]
export type CompanyAction = ActionBy<'COMPANY'>
type InstallationAction = ActionBy<'OPERATOR'>

// The plugin's creator role: only a member who holds it may invite with it.
const CREATOR = fixedRole('owner')
/** The admin plugin's administrator role, on the person, not a company (security S11). */
export const INSTALLATION_ADMINISTRATOR = 'admin'

type RoleAction = MemberAction | CompanyAction

/**
 * Whether the role takes the action, read from the roles the plugin is given (auth.ts). A role of
 * the company's own holds the member's base besides its connectors, which no action here reads.
 */
export function allows(role: Role, action: RoleAction): boolean {
  const { statement } = ACTIONS[action]
  if (statement === undefined) return true
  const held = COMPANY_ROLES[fixedNameOf(role) ?? 'member']
  return held.authorize(statement).success
}

/** Who acts on a member: the role of a member of the company, or the operator, who has none. */
export type Actor = Role | 'OPERATOR'

/**
 * Whether the actor may take a member of role `target` out of the company, or, when `next` names a
 * role, change it to that (founder, step 6: 1A and the answer on who changes whom). The owner and
 * the operator may do both to anyone; the administrator only to administrators and members, and
 * never gives the owner role; the member to no one. A person may always take themselves out: the
 * caller decides that, for the rank table knows no one by name.
 */
export function rankAllows(actor: Actor, target: Role, next?: Role): boolean {
  if (actor === 'OPERATOR' || actor === 'owner') return true
  if (actor === 'admin') return target !== 'owner' && next !== 'owner'
  return false
}

let sealMember: (companyId: CompanyId, personId: PersonId, role: Role) => MemberProof
let sealCompanyOperator: (
  companyId: CompanyId,
  personId: PersonId,
  inviter: OperatorRow,
  firstOwner: boolean,
) => CompanyOperatorProof
let sealOperator: (personId: PersonId, inviter: OperatorRow) => OperatorProof

/** The operator's row, read and held by the admission, which the plugin's adapter names as inviter. */
export type OperatorRow = typeof user.$inferSelect

// Each proof is nominal: its constructor is private and its private member keeps an object of the
// same shape from passing as one, so only this file makes a proof (security S7, code C16).

/** A member of the company, by the role the membership holds. */
export class MemberProof {
  readonly kind = 'MEMBER'
  readonly companyId: CompanyId
  readonly personId: PersonId
  readonly role: Role
  declare private readonly nominal: never

  private constructor(companyId: CompanyId, personId: PersonId, role: Role) {
    this.companyId = companyId
    this.personId = personId
    this.role = role
  }

  static {
    sealMember = (companyId, personId, role) => new MemberProof(companyId, personId, role)
  }
}

/**
 * The operator on a company, whether it has members or not and without being one: it acts as an
 * owner on the company's people and invites owners. `firstOwner` says the company has no member yet.
 */
export class CompanyOperatorProof {
  readonly kind = 'COMPANY_OPERATOR'
  readonly companyId: CompanyId
  readonly personId: PersonId
  readonly inviter: OperatorRow
  readonly firstOwner: boolean
  declare private readonly nominal: never

  private constructor(
    companyId: CompanyId,
    personId: PersonId,
    inviter: OperatorRow,
    firstOwner: boolean,
  ) {
    this.companyId = companyId
    this.personId = personId
    this.inviter = inviter
    this.firstOwner = firstOwner
  }

  static {
    sealCompanyOperator = (companyId, personId, inviter, firstOwner) =>
      new CompanyOperatorProof(companyId, personId, inviter, firstOwner)
  }
}

/** The operator, on the installation. */
export class OperatorProof {
  readonly kind = 'OPERATOR'
  readonly personId: PersonId
  readonly inviter: OperatorRow
  declare private readonly nominal: never

  private constructor(personId: PersonId, inviter: OperatorRow) {
    this.personId = personId
    this.inviter = inviter
  }

  static {
    sealOperator = (personId, inviter) => new OperatorProof(personId, inviter)
  }
}

export type CompanyProof = MemberProof | CompanyOperatorProof

/** The rank the proof acts with on the company's people. */
export function actorOf(admitted: CompanyProof): Actor {
  return admitted.kind === 'MEMBER' ? admitted.role : 'OPERATOR'
}

/** Whether a person's installation role makes them the operator. */
export function mayOperate(role: unknown): boolean {
  return role === INSTALLATION_ADMINISTRATOR
}

/** Whether the address belongs to the operator, as the library stores it. */
export async function isOperator(tx: ReadTx, email: Email): Promise<boolean> {
  const [row] = await tx
    .select({ role: user.role })
    .from(user)
    .where(eq(user.email, storedAddress(email)))
  return mayOperate(row?.role)
}

/** The person's row when their role makes them the operator, held until commit when `locks`. */
async function operatorRow(tx: ReadTx, personId: PersonId, locks: boolean) {
  const query = tx.select().from(user).where(eq(user.id, personId))
  const [row] = await (locks ? query.for('no key update') : query)
  return row !== undefined && mayOperate(row.role) ? row : undefined
}

/**
 * The operator on an existing company, read under the company's lock the caller holds, so an accept
 * cannot add the first owner between this read and the write (security S8).
 */
async function admitCompanyOperator(input: CompanyInput, action: CompanyAction) {
  const operator = await operatorRow(input.tx, input.personId, ACTIONS[action].locks)
  if (operator === undefined) return undefined
  const [found] = await input.tx
    .select({ id: company.id })
    .from(company)
    .where(eq(company.id, input.companyId))
  if (found === undefined) return undefined
  const [anyone] = await input.tx
    .select({ id: member.id })
    .from(member)
    .where(eq(member.organizationId, input.companyId))
    .limit(1)
  return sealCompanyOperator(input.companyId, input.personId, operator, anyone === undefined)
}

type CompanyInput = { tx: ReadTx; personId: PersonId; companyId: CompanyId }

/**
 * The role a person holds in the company now, read in the caller's transaction, shared-locked when
 * a role action is about to be decided on it; none for an outsider and an unknown company.
 */
export async function roleOf(
  tx: ReadTx,
  companyId: CompanyId,
  personId: PersonId,
  locks = false,
): Promise<Role | undefined> {
  const query = tx
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, companyId), eq(member.userId, personId)))
  const [row] = await (locks ? query.for('share') : query)
  return row === undefined ? undefined : Role.parse(row.role)
}

function membershipOf(input: CompanyInput, action: RoleAction) {
  return roleOf(input.tx, input.companyId, input.personId, ACTIONS[action].locks)
}

function admitMember(input: CompanyInput, role: Role, action: RoleAction): MemberProof {
  if (!allows(role, action)) throw new Failure('NOT_FOUND', { details: { reason: 'FORBIDDEN' } })
  return sealMember(input.companyId, input.personId, role)
}

/**
 * A company the Central is deleting admits no one, the operator included: the same not-found as
 * any other, with the reason only in the log (security S10). The mark is read after the caller's
 * company lock, so a deletion that has marked the company is seen (S8).
 */
async function refuseIfDeleting(input: Omit<CompanyInput, 'personId'>): Promise<void> {
  const [row] = await input.tx
    .select({ since: company.deletingSince })
    .from(company)
    .where(eq(company.id, input.companyId))
  if (row?.since != null) throw new Failure('NOT_FOUND', { details: { reason: 'DELETING' } })
}

/**
 * Reads the person's membership and decides by its role. An outsider, an unknown company and a
 * role without the action get the same not-found; only the log tells them apart (security S10).
 */
export async function admit(input: CompanyInput & { action: MemberAction }): Promise<MemberProof> {
  const role = await membershipOf(input, input.action)
  if (role === undefined) throw new Failure('NOT_FOUND', { details: { reason: 'OUTSIDER' } })
  const admitted = admitMember(input, role, input.action)
  await refuseIfDeleting(input)
  return admitted
}

/** The person and the company of the session, the only scope a member's work runs in. */
export type Member = Readonly<{ personId: PersonId; companyId: CompanyId }>

/**
 * The one door of a member's work on their company: the admission and the work in one transaction,
 * in the member's scope, so the role that decided is held until the work commits (security S7, S8).
 * A read admits only an action that holds no row, which a read-only transaction cannot hold.
 */
export function memberDoors(database: Database) {
  return Object.freeze({
    commandAs<T>(
      who: Member,
      action: MemberAction,
      work: (tx: CommandTx, proof: MemberProof) => Promise<T>,
    ): Promise<T> {
      return database.command(memberScope(who), async (tx) =>
        work(tx, await admit({ tx, ...who, action })),
      )
    },
    readAs<T>(
      who: Member,
      action: MemberReadAction,
      work: (tx: ReadTx, proof: MemberProof) => Promise<T>,
    ): Promise<T> {
      return database.read(memberScope(who), async (tx) =>
        work(tx, await admit({ tx, ...who, action })),
      )
    },
  })
}

/**
 * Admits a person who only uses an app of the company, whose row the caller read (step 18): the
 * company being deleted refuses them as it refuses a member.
 */
export async function admitAppUser(tx: ReadTx, input: { companyId: CompanyId }): Promise<void> {
  await refuseIfDeleting({ tx, companyId: input.companyId })
}

/**
 * Admits the writer of a member's job title and department: the person for themselves, as any
 * member reads the company; for another, a member whose role may change roles, or the operator.
 */
export async function admitProfileWriter(
  input: CompanyInput & { owner: PersonId },
): Promise<CompanyProof> {
  if (input.owner === input.personId) return await admit({ ...input, action: 'readCompany' })
  try {
    return await admitCompany({ ...input, action: 'changeRole' })
  } catch (error) {
    if (error instanceof Failure && error.details.reason === 'FORBIDDEN') {
      throw new Failure('NOT_IN_ROLE', { named: { operation: PROFILE_OF_ANOTHER } })
    }
    throw error
  }
}

/**
 * Admits a member who may take the action, or the operator on the company. Anyone else gets
 * `admit`'s not-found.
 */
export async function admitCompany(
  input: CompanyInput & { action: CompanyAction },
): Promise<CompanyProof> {
  const role = await membershipOf(input, input.action)
  const admitted =
    role === undefined
      ? await admitCompanyOperator(input, input.action)
      : admitMember(input, role, input.action)
  if (admitted === undefined) throw new Failure('NOT_FOUND', { details: { reason: 'OUTSIDER' } })
  await refuseIfDeleting(input)
  return admitted
}

/** Admits the operator on the installation, by the role read in the caller's transaction (S11). */
export async function admitOperator(input: {
  tx: ReadTx
  personId: PersonId
  action: InstallationAction
}): Promise<OperatorProof> {
  const operator = await operatorRow(input.tx, input.personId, ACTIONS[input.action].locks)
  if (operator === undefined) throw new Failure('NOT_FOUND', { details: { reason: 'FORBIDDEN' } })
  return sealOperator(input.personId, operator)
}

/**
 * The roles an admitted proof may invite with: the plugin keeps its creator role to its holders,
 * and the operator invites only an owner. The company's own roles come after the four fixed ones.
 */
export async function mayInviteAs(tx: ReadTx, admitted: CompanyProof): Promise<Role[]> {
  switch (admitted.kind) {
    case 'MEMBER': {
      if (!allows(admitted.role, 'invite')) return []
      const all = await roleNamesOf(tx, admitted.companyId)
      return all.filter((role) => role !== CREATOR || admitted.role === CREATOR)
    }
    case 'COMPANY_OPERATOR':
      return [...OPERATOR_INVITES_AS]
    default:
      return admitted satisfies never
  }
}
