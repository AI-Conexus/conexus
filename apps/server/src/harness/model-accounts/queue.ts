import type { CompanyId, ModelAccountId, ModelId, PersonId } from '@conexus/hub-api'
import { PROVIDER_REGISTRY, parseModelString } from '@mastra/core/llm'
import { and, asc, eq } from 'drizzle-orm'
import type { IdentityPorts } from '../../hub/identity/public.ts'
import type { Database, ReadTx } from '../../platform/database.ts'
import { memberScope } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { Failure, logFailure } from '../../platform/failure.ts'
import type { SealKeys } from '../../platform/seal.ts'
import type { Access } from './access.ts'
import { accessOf } from './access.ts'
import { AccountRow, columns, contextOf, inOrder } from './accounts.ts'
import type { AccountFailure } from './errors.ts'
import type { GoogleCalls } from './google/port.ts'
import { isChoosable } from './providers.ts'
import { readServedOf } from './served.ts'
import { modelAccount } from './tables.ts'

export type QueueDeps = {
  database: Database
  identity: IdentityPorts
  sealKeys: SealKeys
  googleCalls: GoogleCalls
  log: FailureLog
}

/** The provider of a router model, as Mastra reads it; a model that names none is not one. */
export function providerOf(modelId: ModelId): string {
  const { provider } = parseModelString(modelId)
  if (provider === null) throw new Failure('MODEL_UNKNOWN')
  return provider
}

/** The provider's name as the registry has it, such as "Anthropic", for the notices. */
export function providerName(provider: string): string {
  return Object.entries(PROVIDER_REGISTRY).find(([id]) => id === provider)?.[1].name ?? provider
}

export type Asker = { companyId: CompanyId; personId: PersonId }

async function providerRows(tx: ReadTx, asker: Asker, model: ModelId) {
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
 * The model a conversation changes to: one the picker does not offer is `MODEL_UNKNOWN`, and one
 * the person has no account for is `MODEL_NO_ACCOUNT` (`hasAccount`). No credential is opened.
 */
export async function conversationModel(
  deps: QueueDeps,
  asker: Asker,
  asked: ModelId,
): Promise<ModelId> {
  return deps.identity.readAs(asker, 'useConversations', async (tx) => {
    if (!isChoosable(asked)) throw new Failure('MODEL_UNKNOWN')
    if (!(await hasAccount(tx, asker, asked))) throw new Failure('MODEL_NO_ACCOUNT')
    return asked
  })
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
