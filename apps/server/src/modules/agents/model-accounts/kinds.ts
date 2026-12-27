import type { CompanyId, Person, SignInKind, StateOf, setAccountKinds } from '@conexus/contracts'
import { SignInKind as SignInKindSchema } from '@conexus/contracts'
import { and, eq, notInArray } from 'drizzle-orm'
import type { Database, ReadTx } from '../../../infra/database/database.ts'
import { transactionLock } from '../../../infra/database/database.ts'
import type { Edit } from '../../../infra/edit/edit.ts'
import { asSent, noRule } from '../../../infra/edit/edit.ts'
import { Failure } from '../../../infra/failure.ts'
import type { IdentityPorts, OperatorProof } from '../../../platform/identity/index.ts'
import { companyAccountKind } from './schema.ts'

type Deps = { database: Database; identity: IdentityPorts }
type OfClient = { person: Person; companyId: CompanyId }

/** The sign-in kinds the operators opened to the company; the API key is open to every company. */
export async function openKindsOf(tx: ReadTx, companyId: CompanyId): Promise<Set<SignInKind>> {
  const rows = await tx
    .select({ kind: companyAccountKind.kind })
    .from(companyAccountKind)
    .where(eq(companyAccountKind.companyId, companyId))
  return new Set(rows.map(({ kind }) => SignInKindSchema.parse(kind)))
}

function sorted(kinds: Iterable<SignInKind>): SignInKind[] {
  return SignInKindSchema.options.filter((kind) => new Set(kinds).has(kind))
}

/** The operator's own scope on the client's company, which identity admits (security S11). */
async function admitted(
  deps: Deps,
  tx: ReadTx,
  input: OfClient,
  action: 'operateClients' | 'setAccountKinds',
) {
  const proof: OperatorProof = await deps.identity.admitOperator({
    tx,
    personId: input.person.id,
    action,
  })
  const name = await deps.identity.companyNameOf(tx, {
    admitted: proof,
    companyId: input.companyId,
  })
  if (name === undefined) throw new Failure('NOT_FOUND', { details: { reason: 'NO_COMPANY' } })
  return proof
}

function operatorScope(input: OfClient) {
  return { kind: 'OPERATOR', personId: input.person.id, companyId: input.companyId } as const
}

/** The kinds a client's company may link, for the operator. */
export function readKinds(deps: Deps, input: OfClient) {
  return deps.database.read(operatorScope(input), async (tx) => {
    await admitted(deps, tx, input, 'operateClients')
    return { kinds: sorted(await openKindsOf(tx, input.companyId)) }
  })
}

/**
 * Sets the final list of a company's sign-in kinds, over the list the operator saw. Accounts of a
 * kind taken out stay, shown "desligada pela Conexus", and work again when it comes back (founder, C2).
 */
export function setKinds(deps: Deps, input: OfClient, edit: Edit<StateOf<typeof setAccountKinds>>) {
  return deps.database.command(operatorScope(input), async (tx) => {
    await admitted(deps, tx, input, 'setAccountKinds')
    const ofCompany = eq(companyAccountKind.companyId, input.companyId)
    return edit.commit((work) => work(tx), {
      // A company with no kind has no row to hold, so its writers meet at a lock of their own.
      lock: () => transactionLock(tx, `conexus.account-kinds:${input.companyId}`),
      read: async () => ({ kinds: [...(await openKindsOf(tx, input.companyId))] }),
      canonical: asSent,
      valid: noRule,
      write: async (_, next) => {
        const kinds = sorted(next.kinds)
        await tx
          .delete(companyAccountKind)
          .where(
            kinds.length === 0
              ? ofCompany
              : and(ofCompany, notInArray(companyAccountKind.kind, kinds)),
          )
        if (kinds.length > 0) {
          await tx
            .insert(companyAccountKind)
            .values(kinds.map((kind) => ({ companyId: input.companyId, kind })))
            .onConflictDoNothing()
        }
        return { kinds }
      },
      already: (_, now) => Promise.resolve({ kinds: sorted(now.kinds) }),
    })
  })
}
