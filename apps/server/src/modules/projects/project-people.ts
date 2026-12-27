import type { CompanyId, Person, PersonId, ProjectId, ProjectPeople } from '@conexus/contracts'
import { PersonId as PersonIdSchema } from '@conexus/contracts'
import { and, asc, eq, isNull } from 'drizzle-orm'
import type { CommandTx, ReadTx } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import type { MemberProof } from '../../platform/identity/index.ts'
import { roleAllows } from '../../platform/identity/index.ts'
import type { AccessDeps } from './app-access.ts'
import { whoOf } from './app-access.ts'
import { liveProjectOf } from './hosts.ts'
import { project, projectMember } from './schema.ts'

type OfProject = { person: Person; companyId: CompanyId; projectId: ProjectId }
type OfProjectPerson = OfProject & { personId: PersonId }

function rowOf(ids: { projectId: ProjectId; personId: PersonId }) {
  return and(eq(projectMember.projectId, ids.projectId), eq(projectMember.personId, ids.personId))
}

/** The person's row in the Projeto, `creator` marking who created it; none when they are not in it. */
async function memberOf(tx: ReadTx, ids: { projectId: ProjectId; personId: PersonId }) {
  const [row] = await tx
    .select({ creator: projectMember.creator })
    .from(projectMember)
    .where(rowOf(ids))
  return row
}

function readsAll(proof: MemberProof) {
  return roleAllows(proof.role, { project: ['readAll'] })
}

/** Who created the Projeto stays in it unless an owner or an administrator takes them out. */
function stays(proof: MemberProof, creator: boolean) {
  return creator && !readsAll(proof)
}

/** Who created the Projeto, an owner and an administrator give and take it (F1). */
async function mayShare(tx: ReadTx, ids: OfProject, proof: MemberProof): Promise<boolean> {
  if (readsAll(proof)) return true
  const own = await memberOf(tx, { projectId: ids.projectId, personId: proof.personId })
  return own?.creator === true
}

/**
 * Who is in the Projeto, each row saying whether the viewer may take it out as `takeOut` admits, and
 * who builds and is not in it yet, for who may give it.
 */
export function readProjectPeople(deps: AccessDeps, input: OfProject): Promise<ProjectPeople> {
  return deps.identity.readAs(whoOf(input), 'readProjects', async (tx, proof) => {
    const { companyId, projectId } = input
    if ((await liveProjectOf(tx, input, { kind: 'PERSON', proof })) === undefined)
      throw new Failure('NOT_FOUND', { details: { reason: 'NO_PROJECT' } })
    const rows = await tx
      .select({ personId: projectMember.personId, creator: projectMember.creator })
      .from(projectMember)
      .where(and(eq(projectMember.companyId, companyId), eq(projectMember.projectId, projectId)))
      .orderBy(asc(projectMember.grantedAt))
    const ids = rows.map((row) => PersonIdSchema.parse(row.personId))
    const named = await deps.identity.peopleNamed(tx, ids)
    const share = await mayShare(tx, input, proof)
    const people = rows.flatMap((row) => {
      const person = named.get(PersonIdSchema.parse(row.personId))
      const mayRemove = share && !stays(proof, row.creator)
      return person === undefined ? [] : [{ ...person, creator: row.creator, mayRemove }]
    })
    if (!share) return { people, mayShare: false, mayShareWith: [] }
    const builders = new Set(
      await deps.identity.membersAllowed(tx, { companyId, action: 'readProjects', locks: false }),
    )
    const mayShareWith = (await deps.identity.companyMembersOf(tx, companyId)).filter(
      (one) => builders.has(one.personId) && !ids.includes(one.personId),
    )
    return { people, mayShare: true, mayShareWith }
  })
}

/**
 * The Projeto held for update, then who acts reaching it, their row held (S8): two changes to one
 * Projeto take turns, the second seeing what the first committed (criterion 31). Who neither
 * created it nor reads every Projeto is not found, as an action they cannot take (S10).
 */
async function enterSharing(tx: CommandTx, input: OfProjectPerson, proof: MemberProof) {
  const { companyId, projectId } = input
  await tx
    .select({ id: project.id })
    .from(project)
    .where(
      and(
        eq(project.id, projectId),
        eq(project.companyId, companyId),
        isNull(project.deletingSince),
      ),
    )
    .for('no key update')
  if ((await liveProjectOf(tx, input, { kind: 'PERSON', proof })) === undefined)
    throw new Failure('NOT_FOUND', { details: { reason: 'NO_PROJECT' } })
  if (!(await mayShare(tx, input, proof)))
    throw new Failure('NOT_FOUND', { details: { reason: 'NOT_CREATOR' } })
}

/**
 * Gives the Projeto to a member who builds, held until the commit so a removal from the company
 * waits for the row it would take (S8); a repeat answers as the first. Answers whether a row entered.
 */
export function shareWith(deps: AccessDeps, input: OfProjectPerson): Promise<boolean> {
  return deps.identity.commandAs(whoOf(input), 'shareProject', async (tx, proof) => {
    await enterSharing(tx, input, proof)
    const { companyId, projectId, personId } = input
    const builders = await deps.identity.membersAllowed(tx, {
      companyId,
      action: 'readProjects',
      locks: true,
    })
    if (!builders.includes(personId)) {
      const members = await deps.identity.companyMembersOf(tx, companyId)
      if (members.some((one) => one.personId === personId))
        throw new Failure('PROJECT_PERSON_NOT_BUILDER')
      throw new Failure('NOT_FOUND', { details: { reason: 'NOT_A_MEMBER' } })
    }
    const entered = await tx
      .insert(projectMember)
      .values({ companyId, projectId, personId })
      .onConflictDoNothing()
      .returning({ personId: projectMember.personId })
    return entered.length > 0
  })
}

/**
 * Takes a person out of the Projeto, then, after the commit, ends their sessions in its Prévia and
 * app, as taking an app's access does (security S13): should that fail, their next call is refused
 * anyway. Who created it, only an owner or an administrator takes out. Answers whether a row left.
 */
export async function takeOut(deps: AccessDeps, input: OfProjectPerson): Promise<boolean> {
  const { projectId, personId } = input
  const left = await deps.identity.commandAs(whoOf(input), 'shareProject', async (tx, proof) => {
    await enterSharing(tx, input, proof)
    const target = await memberOf(tx, { projectId, personId })
    if (stays(proof, target?.creator === true))
      throw new Failure('NOT_FOUND', { details: { reason: 'CREATOR_STAYS' } })
    const deleted = await tx
      .delete(projectMember)
      .where(rowOf({ projectId, personId }))
      .returning({ personId: projectMember.personId })
    return deleted.length > 0
  })
  await deps.endAppSessions({ projectId, personId })
  return left
}
