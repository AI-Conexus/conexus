import type {
  assignModelAccount,
  changeModelAccount,
  ModelDefault,
  Owner,
  orderModelAccounts,
  ProviderId,
  StateOf,
  setModelFallback,
} from '@conexus/contracts'
import { ModelAccountId } from '@conexus/contracts'
import { and, asc, eq, inArray } from 'drizzle-orm'
import type { ReadTx } from '../../../infra/database/database.ts'
import { transactionLock, violatedReference } from '../../../infra/database/database.ts'
import type { Compared, Edit } from '../../../infra/edit/edit.ts'
import { asSent, noRule } from '../../../infra/edit/edit.ts'
import { Failure } from '../../../infra/failure.ts'
import type { Deps, Viewer } from './accounts.ts'
import {
  AccountRow,
  accountView,
  actionFor,
  columns,
  contextOf,
  heldFor,
  labelOf,
  lockedRow,
  lockQueue,
  ofCompany,
  ofQueue,
  standingAccount,
  viewOf,
  whoOf,
} from './accounts.ts'
import { choicesIn } from './choices.ts'
import { fallbackOf } from './fallback.ts'
import { isChoosable } from './providers.ts'
import {
  companyModel,
  companyModelFallback,
  modelAccount,
  modelAccountAssignee,
  personModelDefault,
} from './schema.ts'
import { effortsOf } from './thinking.ts'

const ASSIGNEE_MEMBER_KEY = 'model_account_assignee_member_fkey'

type OfAccount = Viewer & { accountId: ModelAccountId }

/** Renames, pauses or resumes over what the person saw (code C38); a refused account is linked again. */
export function change(
  deps: Deps,
  input: OfAccount,
  edit: Edit<StateOf<typeof changeModelAccount>>,
) {
  return deps.identity.commandAs(whoOf(input), 'manageOwnModelAccounts', (tx, proof) => {
    async function answered() {
      return { account: await accountView(tx, input, input.accountId) }
    }
    return edit.commit((work) => work(tx), {
      // A member is refused on a company account here; a removed account is a change (read).
      lock: () => heldFor(tx, proof, input, input.accountId),
      read: () => standingAccount(tx, input, input.accountId),
      canonical: ({ label, state }) => ({
        ...(label === undefined ? {} : { label: labelOf(label) }),
        ...(state === undefined ? {} : { state }),
      }),
      valid: (_, changed) => {
        if (changed.state === 'refused')
          throw new Failure('REQUEST_MALFORMED', { details: { reason: 'REFUSED_IS_THE_SYSTEMS' } })
      },
      // No revision: it says which credential the account holds, and a rename changes none.
      write: async (_, _next, previous, changed) => {
        if (changed.state !== undefined && previous.state === 'refused')
          throw new Failure('MODEL_ACCOUNT_LINK_AGAIN')
        await tx.update(modelAccount).set(changed).where(ofCompany(input, input.accountId))
        return answered()
      },
      already: answered,
    })
  })
}

/**
 * Gives a company account to these people, the final list (P1, P3): with none, it is everyone's
 * again. Someone who is not a member is refused by the foreign key, as not found (S10).
 */
export function assign(
  deps: Deps,
  input: OfAccount,
  edit: Edit<StateOf<typeof assignModelAccount>>,
) {
  return deps.identity.commandAs(whoOf(input), 'manageModelAccounts', (tx) => {
    async function answered() {
      return { account: await accountView(tx, input, input.accountId) }
    }
    return edit.commit((work) => work(tx), {
      lock: async () => {
        const row = await lockedRow(tx, input, input.accountId)
        if (row !== undefined && row.personId !== null) throw new Failure('MODEL_ACCOUNT_PERSONAL')
      },
      read: async () => {
        const view = await standingAccount(tx, input, input.accountId)
        return view && { personIds: view.assignees }
      },
      canonical: asSent,
      valid: noRule,
      write: async (_, next) => {
        await tx
          .delete(modelAccountAssignee)
          .where(eq(modelAccountAssignee.accountId, input.accountId))
        if (next.personIds.length > 0) {
          try {
            await tx.insert(modelAccountAssignee).values(
              next.personIds.map((personId) => ({
                accountId: input.accountId,
                companyId: input.companyId,
                personId,
              })),
            )
          } catch (error) {
            if (violatedReference(error) === ASSIGNEE_MEMBER_KEY)
              throw new Failure('NOT_FOUND', { details: { reason: 'NOT_A_MEMBER' }, cause: error })
            throw error
          }
        }
        return answered()
      },
      already: answered,
    })
  })
}

/**
 * Throws a default's refusal, in the order a form fixes them: a model the picker does not offer, a level the model
 * does not take, a provider with no account connected in this scope (P5).
 */
async function assertDefaultAllowed(
  tx: ReadTx,
  viewer: Viewer,
  owner: Owner,
  chosen: ModelDefault,
) {
  if (!isChoosable(chosen.model)) throw new Failure('MODEL_UNKNOWN')
  if (!effortsOf(chosen.model).includes(chosen.effort)) throw new Failure('EFFORT_UNSUPPORTED')
  const choices = await choicesIn(tx, viewer, owner)
  if (!choices.some((one) => one.models.some((model) => model.id === chosen.model)))
    throw new Failure('MODEL_NO_ACCOUNT')
}

/** Sets the company's default model and level: the final state, the last write wins. */
export function setDefault(deps: Deps, input: Viewer & ModelDefault) {
  return deps.identity.commandAs(whoOf(input), 'manageModelAccounts', async (tx) => {
    const { model, effort } = input
    await assertDefaultAllowed(tx, input, 'company', { model, effort })
    await tx
      .insert(companyModel)
      .values({ companyId: input.companyId, model, effort })
      .onConflictDoUpdate({ target: companyModel.companyId, set: { model, effort } })
    return { defaultModel: { model, effort } }
  })
}

/** Sets the person's own default model and level: the final state, the last write wins. */
export function setMine(deps: Deps, input: Viewer & ModelDefault) {
  return deps.identity.commandAs(whoOf(input), 'manageOwnModelAccounts', async (tx) => {
    const { model, effort } = input
    await assertDefaultAllowed(tx, input, 'me', { model, effort })
    await tx
      .insert(personModelDefault)
      .values({ companyId: input.companyId, personId: input.person.id, model, effort })
      .onConflictDoUpdate({
        target: [personModelDefault.companyId, personModelDefault.personId],
        set: { model, effort },
      })
    return { mine: { model, effort } }
  })
}

/** Clears the person's own default; with none it changes nothing and answers the same. */
export function clearMine(deps: Deps, input: Viewer) {
  return deps.identity.commandAs(whoOf(input), 'manageOwnModelAccounts', async (tx) => {
    await tx
      .delete(personModelDefault)
      .where(
        and(
          eq(personModelDefault.companyId, input.companyId),
          eq(personModelDefault.personId, input.person.id),
        ),
      )
  })
}

/**
 * Orders one queue by every one of its ids (criterion 14), over the order the person saw. The
 * queue's lock and its rows' locks make two orders, or an order and a link, meet in turn. The
 * position's unique constraint is checked at commit.
 */
export function order(
  deps: Deps,
  input: Viewer & { owner: Owner; provider: ProviderId },
  edit: Edit<StateOf<typeof orderModelAccounts>>,
) {
  return deps.identity.commandAs(whoOf(input), actionFor(input.owner), (tx) => {
    const queue = {
      companyId: input.companyId,
      personId: input.owner === 'company' ? null : input.person.id,
      provider: input.provider,
    }
    async function answered(ids: ModelAccountId[]) {
      if (ids.length === 0) return { accounts: [] }
      const ordered = await tx
        .select(columns)
        .from(modelAccount)
        .where(and(eq(modelAccount.companyId, input.companyId), inArray(modelAccount.id, ids)))
        .orderBy(asc(modelAccount.position))
      const context = await contextOf(tx, input.companyId)
      return { accounts: ordered.map((row) => viewOf(AccountRow.parse(row), context)) }
    }
    return edit.commit((work) => work(tx), {
      lock: () => lockQueue(tx, queue),
      read: async () => {
        const rows = await tx
          .select({ id: modelAccount.id })
          .from(modelAccount)
          .where(ofQueue(queue))
          .orderBy(asc(modelAccount.position))
          .for('update')
        return { ids: rows.map(({ id }) => ModelAccountId.parse(id)) }
      },
      canonical: asSent,
      valid: noRule,
      write: async (_, next, previous) => {
        const held = new Set(previous.ids)
        if (
          new Set(next.ids).size !== next.ids.length ||
          next.ids.length !== held.size ||
          !next.ids.every((id) => held.has(id))
        )
          throw new Failure('REQUEST_MALFORMED', { details: { reason: 'NOT_THE_QUEUE' } })
        for (const [position, id] of next.ids.entries()) {
          await tx.update(modelAccount).set({ position }).where(ofCompany(input, id))
        }
        return answered(next.ids)
      },
      already: (_, now) => answered(now.ids),
    })
  })
}

/** Removes an account with its credential; one already gone answers the same (criterion 15). */
export function remove(deps: Deps, input: Viewer & { accountId: ModelAccountId }) {
  return deps.identity.commandAs(whoOf(input), 'manageOwnModelAccounts', async (tx, proof) => {
    const row = await heldFor(tx, proof, input, input.accountId)
    if (row === undefined) return { removed: undefined }
    await tx.delete(modelAccount).where(ofCompany(input, row.id))
    return { removed: { provider: row.provider } }
  })
}

/**
 * Sets the company's automatic switch over what the person saw (code C38). The first write of a
 * company has no row yet, so its writers meet at a lock of their own.
 */
export function setFallback(
  deps: Deps,
  input: Viewer,
  edit: Edit<StateOf<typeof setModelFallback>>,
): Promise<Compared<StateOf<typeof setModelFallback>['fallback']>> {
  return deps.identity.commandAs(whoOf(input), 'manageModelAccounts', (tx) =>
    edit.commit((work) => work(tx), {
      lock: () => transactionLock(tx, `conexus.model-fallback:${input.companyId}`),
      read: async () => ({ fallback: await fallbackOf(tx, input.companyId) }),
      canonical: asSent,
      valid: noRule,
      write: async (_, { fallback }) => {
        if (!fallback.chain.every(isChoosable)) throw new Failure('MODEL_UNKNOWN')
        await tx
          .insert(companyModelFallback)
          .values({ companyId: input.companyId, ...fallback, revision: 1 })
          .onConflictDoUpdate({ target: companyModelFallback.companyId, set: fallback })
        return fallback
      },
      already: (_, now) => Promise.resolve(now.fallback),
    }),
  )
}
