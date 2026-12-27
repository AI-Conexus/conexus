import type { CompanyId, ModelAccountId, ModelId, PersonId } from '@conexus/contracts'
import { parseModelString } from '@mastra/core/llm'
import { and, asc, eq } from 'drizzle-orm'
import type { SealKeys } from '../../../infra/crypto/seal.ts'
import type { Database, ReadTx } from '../../../infra/database/database.ts'
import { memberScope } from '../../../infra/database/database.ts'
import type { FailureLog } from '../../../infra/failure.ts'
import { Failure, logFailure } from '../../../infra/failure.ts'
import type { IdentityPorts } from '../../../platform/identity/index.ts'
import type { Access } from './access.ts'
import { accessOf } from './access.ts'
import { AccountRow, columns, contextOf, inOrder } from './accounts.ts'
import type { AccountFailure } from './errors.ts'
import { modelAccount } from './schema.ts'
import { readServedOf } from './served.ts'

export type QueueDeps = {
  database: Database
  identity: IdentityPorts
  sealKeys: SealKeys
  log: FailureLog
}

/** The provider of a router model, as Mastra reads it; a model that names none is not one. */
export function providerOf(modelId: ModelId): string {
  const { provider } = parseModelString(modelId)
  if (provider === null) throw new Failure('MODEL_UNKNOWN')
  return provider
}

export type Asker = { companyId: CompanyId; personId: PersonId }

export async function providerRows(tx: ReadTx, asker: Asker, model: ModelId) {
  const rows = await tx
    .select(columns)
    .from(modelAccount)
    .where(
      and(
        eq(modelAccount.companyId, asker.companyId),
        eq(modelAccount.provider, providerOf(model)),
      ),
    )
    .orderBy(asc(modelAccount.position))
  const context = await contextOf(tx, asker.companyId)
  return { rows: rows.map((row) => AccountRow.parse(row)), context }
}

/** The person's access to `model` (`accessOf`), every account counted; the caller admitted the person. */
async function accessIn(tx: ReadTx, asker: Asker, model: ModelId): Promise<Access> {
  const { rows, context } = await providerRows(tx, asker, model)
  return accessOf(inOrder(rows, context, asker.personId), context, model)
}

/**
 * Whether the person has an account for the model, one to call now or one waiting in a limit, out
 * of credit or refused.
 */
export async function hasAccount(tx: ReadTx, who: Asker, model: ModelId): Promise<boolean> {
  return (await accessIn(tx, who, model)).kind !== 'none'
}

/**
 * The provider's refusal kept on the account (study D3, security S34): a limit until its time, a
 * refusal as `refused`, which the account screen shows "Ligue de novo". The same mark twice is the
 * same row; with the database out, the account goes unmarked and its failure is logged.
 */
export async function markAccount(
  deps: QueueDeps,
  owner: Asker,
  accountId: ModelAccountId,
  failure: AccountFailure,
): Promise<void> {
  if (failure.kind === 'missing') return readServedAgain(deps, owner, accountId)
  const set =
    failure.kind === 'limited'
      ? { limitedUntil: failure.until, limitReason: failure.reason }
      : { state: 'refused' as const }
  try {
    await deps.database.command(memberScope(owner), (tx) =>
      tx
        .update(modelAccount)
        .set(set)
        .where(and(eq(modelAccount.id, accountId), eq(modelAccount.companyId, owner.companyId))),
    )
    const code = failure.kind === 'limited' ? 'MODEL_ACCOUNT_LIMITED' : 'MODEL_ACCOUNT_REFUSED'
    deps.log.info({ companyId: owner.companyId, accountId }, code)
  } catch (error) {
    if (!(error instanceof Failure) || error.code !== 'DATABASE_UNAVAILABLE') throw error
    logFailure(deps.log, error)
  }
}

/**
 * A provider that answered "not found" for the model says the list it serves has changed: reads it
 * again with the account's credential. The account is not marked; the models it serves now decide
 * whether the queue keeps it for this one.
 */
async function readServedAgain(deps: QueueDeps, owner: Asker, accountId: ModelAccountId) {
  await readServedOf(deps, memberScope(owner), owner.companyId, accountId, (work) =>
    deps.identity.readAs(owner, 'useConversations', work),
  )
}
