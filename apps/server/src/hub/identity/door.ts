import type { CompanyId, DeclaredOperation, Operation } from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import type { z } from 'zod'
import type { CommandTx, ReadTx } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import type { Answer, Body, Input, RawInput } from '../../platform/http.ts'
import { register } from '../../platform/http.ts'
import type { MemberAction, MemberReadAction } from './actions.ts'
import { ACTIONS } from './actions.ts'
import type { MemberProof } from './admission.ts'
import type { DoorOrder, Member, memberDoors } from './member-doors.ts'

type Doors = ReturnType<typeof memberDoors>

/** A member's operation on their company: its contract declares the action that admits it. */
type MemberOperation = DeclaredOperation & {
  access: MemberAction
  input: { params: z.ZodType<{ companyId: CompanyId }> }
}

/** `never` for an operation that may run with no session: the gate admits a signed-in person. */
type Sessioned<O> = O extends { session: 'optional' | 'none' } | { edge: true } ? never : unknown

/**
 * One request's door: bound to who asks and to the declared action. Only an action that holds no row
 * opens a read-only transaction.
 */
export type Door<A extends MemberAction = MemberAction> = Readonly<
  {
    who: Member
    write<T>(work: (tx: CommandTx, proof: MemberProof) => Promise<T>, order?: DoorOrder): Promise<T>
  } & ([A] extends [MemberReadAction]
    ? { read<T>(work: (tx: ReadTx, proof: MemberProof) => Promise<T>): Promise<T> }
    : unknown)
>

function isReadAction(action: MemberAction): action is MemberReadAction {
  return !ACTIONS[action].locks
}

type Served<O extends Operation> = Answer<Body<O>> | Promise<Answer<Body<O>>>

/**
 * Serves a member's operation by the access its contract declares. The handler opens the door when
 * and as often as it needs, so nothing slow runs in a transaction (data D22). An answer given with
 * no admission is refused, so a handler that forgets the door answers nothing.
 */
export function serveMember<O extends MemberOperation>(
  app: FastifyInstance,
  doors: Doors,
  operation: O & Sessioned<O>,
  handler: (input: Input<O> & { door: Door<O['access']> }) => Served<O>,
): void
export function serveMember(
  app: FastifyInstance,
  doors: Doors,
  operation: MemberOperation,
  // `read` is on the door for every action; the signature above shows it only for one that holds no row.
  handler: (
    input: RawInput & { door: Door<MemberReadAction> },
  ) => Answer<unknown> | Promise<Answer<unknown>>,
): void {
  const { access } = operation
  register(app, operation, async (input) => {
    if (input.person === undefined) throw new Failure('INTERNAL_UNEXPECTED')
    const { companyId } = operation.input.params.parse(input.params)
    const who = { personId: input.person.id, companyId }
    let admitted = false
    function entered<Tx, T>(work: (tx: Tx, proof: MemberProof) => Promise<T>) {
      return (tx: Tx, proof: MemberProof) => {
        admitted = true
        return work(tx, proof)
      }
    }
    const door: Door<MemberReadAction> = {
      who,
      write(work, order) {
        return doors.commandAs(who, access, entered(work), order)
      },
      read(work) {
        if (!isReadAction(access)) throw new Error(`${operation.id} reads by an action that locks`)
        return doors.readAs(who, access, entered(work))
      },
    }
    const reply = await handler({ ...input, door })
    if (!admitted) throw new Failure('INTERNAL_UNEXPECTED')
    return reply
  })
}
