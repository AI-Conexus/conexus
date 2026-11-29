import type { CompanyId, Email, PersonId } from '@conexus/hub-api'
import { fixedRole, OPERATOR_INVITES_AS, Role } from '@conexus/hub-api'
import { and, eq } from 'drizzle-orm'
import type { ReadTx } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import type { CompanyAction, InstallationAction, MemberAction } from './actions.ts'
import { ACTIONS } from './actions.ts'
import { storedAddress } from './auth.ts'
import type { Permits } from './permits.ts'
import { roleNamesOf } from './role-rows.ts'
import { company, member, organizationRole, user } from './tables.ts'

const PROFILE_OF_ANOTHER = 'o cargo e a área de outra pessoa'

// The plugin's creator role: only a member who holds it may invite with it.
const CREATOR = fixedRole('owner')
/** The admin plugin's administrator role, on the person, not a company (security S11). */
export const INSTALLATION_ADMINISTRATOR = 'admin'

type RoleAction = MemberAction | CompanyAction

function isRoleAction(key: string): key is RoleAction {
  return Object.hasOwn(ACTIONS, key) && Reflect.get(ACTIONS, key).by !== 'OPERATOR'
}
const ROLE_ACTIONS = Object.keys(ACTIONS).filter(isRoleAction)
// The actions any member takes, and those whose statement the library is asked about.
const FREE = ROLE_ACTIONS.filter((action) => ACTIONS[action].statement === undefined)
const ASKED = ROLE_ACTIONS.flatMap((action) => {
  const { statement } = ACTIONS[action]
  return statement === undefined ? [] : [{ action, statement }]
})

/** Whether the role takes the action in the company, asked of the library as the admission asks. */
export async function roleTakes(input: {
  tx: ReadTx
  permits: Permits
  companyId: CompanyId
  role: Role
  action: RoleAction
}): Promise<boolean> {
  const { statement } = ACTIONS[input.action]
  if (statement === undefined) return true
  const { tx, companyId, role } = input
  const [answer] = await input.permits(tx, { companyId, role, statements: [statement] })
  return answer === true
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

let sealMember: (
  companyId: CompanyId,
  personId: PersonId,
  role: Role,
  allowed: ReadonlySet<RoleAction>,
) => MemberProof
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

/**
 * A member of the company, by the role the membership holds, with every action that role took when
 * it was admitted: the answers of the one read that decided, so a screen's flag and the write agree.
 */
export class MemberProof {
  readonly kind = 'MEMBER'
  readonly companyId: CompanyId
  readonly personId: PersonId
  readonly role: Role
  readonly #allowed: ReadonlySet<RoleAction>
  declare private readonly nominal: never

  private constructor(
    companyId: CompanyId,
    personId: PersonId,
    role: Role,
    allowed: ReadonlySet<RoleAction>,
  ) {
    this.companyId = companyId
    this.personId = personId
    this.role = role
    this.#allowed = allowed
  }

  /** Whether the member's role takes the action, as the admission read it. */
  may(action: RoleAction): boolean {
    return this.#allowed.has(action)
  }

  static {
    sealMember = (companyId, personId, role, allowed) =>
      new MemberProof(companyId, personId, role, allowed)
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
async function admitCompanyOperator(input: Omit<CompanyInput, 'permits'>, action: CompanyAction) {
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

type CompanyInput = { tx: ReadTx; permits: Permits; personId: PersonId; companyId: CompanyId }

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

function membershipOf(input: Omit<CompanyInput, 'permits'>, action: RoleAction) {
  return roleOf(input.tx, input.companyId, input.personId, ACTIONS[action].locks)
}

/**
 * Lock and ask: an action that locks holds the member's row, already, and the row the company stores
 * for the role, before the library answers from it, so a role changed meanwhile waits for the write
 * to commit, and one changed before is what the library reads (S8).
 */
async function admitMember(input: CompanyInput, role: Role, action: RoleAction) {
  const { tx, companyId } = input
  if (ACTIONS[action].locks) {
    await tx
      .select({ id: organizationRole.id })
      .from(organizationRole)
      .where(and(eq(organizationRole.organizationId, companyId), eq(organizationRole.role, role)))
      .for('share')
  }
  const statements = ASKED.map((one) => one.statement)
  const answers = await input.permits(tx, { companyId, role, statements })
  const granted = ASKED.filter((_, at) => answers[at] === true).map((one) => one.action)
  const allowed = new Set<RoleAction>([...FREE, ...granted])
  if (!allowed.has(action)) throw new Failure('NOT_FOUND', { details: { reason: 'FORBIDDEN' } })
  return sealMember(companyId, input.personId, role, allowed)
}

/**
 * A company the Central is deleting admits no one, the operator included: the same not-found as
 * any other, with the reason only in the log (security S10). The mark is read after the caller's
 * company lock, so a deletion that has marked the company is seen (S8).
 */
async function refuseIfDeleting(input: { tx: ReadTx; companyId: CompanyId }): Promise<void> {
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
  const admitted = await admitMember(input, role, input.action)
  await refuseIfDeleting(input)
  return admitted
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
      : await admitMember(input, role, input.action)
  if (admitted === undefined) throw new Failure('NOT_FOUND', { details: { reason: 'OUTSIDER' } })
  await refuseIfDeleting(input)
  return admitted
}

/**
 * Admits only the operator on the company, for the Central's routes: a member is refused with
 * `admit`'s not-found before any role is asked, as an outsider is.
 */
export async function admitOperatorOnCompany(
  input: Omit<CompanyInput, 'permits'> & { action: CompanyAction },
): Promise<CompanyOperatorProof> {
  const role = await membershipOf(input, input.action)
  const admitted = role === undefined ? await admitCompanyOperator(input, input.action) : undefined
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
      if (!admitted.may('invite')) return []
      const all = await roleNamesOf(tx, admitted.companyId)
      return all.filter((role) => role !== CREATOR || admitted.role === CREATOR)
    }
    case 'COMPANY_OPERATOR':
      return [...OPERATOR_INVITES_AS]
    default:
      return admitted satisfies never
  }
}
