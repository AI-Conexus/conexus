import { randomUUID } from 'node:crypto'
import type { CompanyId, ModelAccount, Owner, Person, SignInId, SignInKind } from '@conexus/hub-api'
import {
  ACCOUNT_LABEL_MAX_LENGTH,
  AccountKind,
  AccountState,
  ModelAccountId,
  PersonId,
  ProviderId,
} from '@conexus/hub-api'
import { and, asc, eq, isNull, max, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { IdentityPorts, MemberProof } from '../../hub/identity/public.ts'
import { personNameColumn } from '../../hub/identity/public.ts'
import type { CommandTx, Database, ReadTx } from '../../platform/database.ts'
import { transactionLock } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { Failure } from '../../platform/failure.ts'
import type { Credential, SealKeys } from '../../platform/seal.ts'
import { open, seal } from '../../platform/seal.ts'
import { openKindsOf } from './kinds.ts'
import { modelAccount, modelAccountAssignee } from './tables.ts'

export type Deps = {
  database: Database
  identity: IdentityPorts
  sealKeys: SealKeys
  log: FailureLog
}
export type Viewer = { person: Person; companyId: CompanyId }

export const HINT_LENGTH = 4

export const AccountRow = z.object({
  id: ModelAccountId,
  personId: PersonId.nullable(),
  kind: AccountKind,
  provider: ProviderId,
  label: z.string().min(1),
  position: z.number().int().nonnegative(),
  state: AccountState,
  limitedUntil: z.date().nullable(),
  limitReason: z.enum(['rate', 'credit']).nullable(),
  hint: z.string().length(HINT_LENGTH).nullable(),
  linkedBy: z.string().nullable(),
  linkedAt: z.date(),
  revision: z.number().int().nonnegative(),
  attemptKey: z.string(),
  served: z.array(z.string()).nullable(),
})
export type AccountRow = z.infer<typeof AccountRow>

// Every column but `sealed`, which the company's role cannot read (Grant A).
export const columns = {
  id: modelAccount.id,
  personId: modelAccount.personId,
  kind: modelAccount.kind,
  provider: modelAccount.provider,
  label: modelAccount.label,
  position: modelAccount.position,
  state: modelAccount.state,
  limitedUntil:
    sql<Date | null>`case when ${modelAccount.limitedUntil} > now() then ${modelAccount.limitedUntil} end`.mapWith(
      modelAccount.limitedUntil,
    ),
  limitReason: modelAccount.limitReason,
  hint: modelAccount.hint,
  linkedBy: personNameColumn(modelAccount.linkedBy),
  linkedAt: modelAccount.linkedAt,
  revision: modelAccount.revision,
  attemptKey: modelAccount.attemptKey,
  served: modelAccount.servedModels,
}

/** The person and the company of the session, who the admission door takes. */
export function whoOf(viewer: Viewer) {
  return { personId: viewer.person.id, companyId: viewer.companyId }
}

/** A name as stored: trimmed, in normal form C, 1 to 60 characters, or the form's 422. */
export function labelOf(typed: string): string {
  const label = typed.trim().normalize('NFC')
  if (label.length < 1 || label.length > ACCOUNT_LABEL_MAX_LENGTH)
    throw new Failure('MODEL_ACCOUNT_LABEL_INVALID')
  return label
}

/**
 * Refuses the admitted role an account of this owner: every member may manage their own, an owner
 * or an administrator the company's; anyone else gets the same not-found (security S10).
 */
export function refuseUnlessMay(admitted: MemberProof, owner: Owner) {
  if (!admitted.may(actionFor(owner)))
    throw new Failure('NOT_FOUND', { details: { reason: 'FORBIDDEN' } })
}

/** What managing an account of this owner asks of the member: the company's, or their own. */
export function actionFor(owner: Owner) {
  return owner === 'company' ? 'manageModelAccounts' : 'manageOwnModelAccounts'
}

export function ownerOf(row: { personId: PersonId | null }): Owner {
  return row.personId === null ? 'company' : 'me'
}

export type Context = { assignees: Map<ModelAccountId, PersonId[]>; open: Set<SignInKind> }

/** Whether the operators keep the account's kind open to the company; the API key always is. */
export function kindOpen(row: Pick<AccountRow, 'kind'>, context: Context): boolean {
  return row.kind === 'api_key' || context.open.has(row.kind)
}

/**
 * Where the account stands in the person's order (step 11, P2): 0 their own, 1 the company's given
 * to them, 2 the company's for everyone; none for one given only to others. Another person's own
 * never reaches here (the row policy).
 */
export function partOf(
  row: Pick<AccountRow, 'id' | 'personId'>,
  context: Context,
  personId: PersonId,
): 0 | 1 | 2 | undefined {
  if (row.personId !== null) return 0
  const given = context.assignees.get(row.id)
  if (given === undefined) return 2
  return given.includes(personId) ? 1 : undefined
}

/** The queue's own test of an account: ready, out of its limit and of a kind left open. */
export function isUsable(row: AccountRow, context: Context): boolean {
  return row.state === 'ready' && row.limitedUntil === null && kindOpen(row, context)
}

/**
 * The accounts the person may call now, in their order (the queue's rule, step 12): `inOrder` less
 * those `isUsable` refuses; `columns` clears `limitedUntil` once the limit passed.
 */
export function usableInOrder(
  rows: AccountRow[],
  context: Context,
  personId: PersonId,
): AccountRow[] {
  return inOrder(
    rows.filter((row) => isUsable(row, context)),
    context,
    personId,
  )
}

/** The accounts the person may use, in any state, in their order: one given only to others is left out. */
export function inOrder(rows: AccountRow[], context: Context, personId: PersonId): AccountRow[] {
  return rows
    .flatMap((row) => {
      const part = partOf(row, context, personId)
      return part === undefined ? [] : [{ row, part }]
    })
    .sort((left, right) => left.part - right.part || left.row.position - right.row.position)
    .map((each) => each.row)
}

/** Every account the transaction's scope may read, with the company's context; the caller admitted the person. */
export async function accountsOf(tx: ReadTx, companyId: CompanyId) {
  const rows = await tx
    .select(columns)
    .from(modelAccount)
    .where(eq(modelAccount.companyId, companyId))
  return { rows: rows.map((row) => AccountRow.parse(row)), context: await contextOf(tx, companyId) }
}

export function viewOf(row: AccountRow, context: Context): ModelAccount {
  const {
    attemptKey: _attemptKey,
    personId: _personId,
    served: _served,
    limitReason: _limitReason,
    revision: _revision,
    ...shown
  } = row
  return {
    ...shown,
    owner: ownerOf(row),
    kindOff: !kindOpen(row, context),
    limitedUntil: row.limitedUntil?.toISOString() ?? null,
    linkedAt: row.linkedAt.toISOString(),
    assignees: context.assignees.get(row.id) ?? [],
  }
}

export async function contextOf(tx: ReadTx, companyId: CompanyId): Promise<Context> {
  const given = await tx
    .select({ accountId: modelAccountAssignee.accountId, personId: modelAccountAssignee.personId })
    .from(modelAccountAssignee)
    .where(eq(modelAccountAssignee.companyId, companyId))
    .orderBy(asc(modelAccountAssignee.personId))
  const assignees = new Map<ModelAccountId, PersonId[]>()
  for (const row of given) {
    const accountId = ModelAccountId.parse(row.accountId)
    assignees.set(accountId, [...(assignees.get(accountId) ?? []), PersonId.parse(row.personId)])
  }
  return { assignees, open: await openKindsOf(tx, companyId) }
}

/** One account the viewer may see, as they see it now. */
export async function standingAccount(
  tx: ReadTx,
  viewer: Viewer,
  id: ModelAccountId,
): Promise<ModelAccount | undefined> {
  const [row] = await tx.select(columns).from(modelAccount).where(ofCompany(viewer, id))
  if (row === undefined) return undefined
  return viewOf(AccountRow.parse(row), await contextOf(tx, viewer.companyId))
}

export async function accountView(tx: ReadTx, viewer: Viewer, id: ModelAccountId) {
  const view = await standingAccount(tx, viewer, id)
  if (view === undefined) throw new Failure('NOT_FOUND')
  return view
}

export function ofCompany(viewer: Viewer, id: ModelAccountId) {
  return and(eq(modelAccount.id, id), eq(modelAccount.companyId, viewer.companyId))
}

/** The row, held until commit: a change, a gift and a removal of one account meet here (C65). */
export async function lockedRow(
  tx: CommandTx,
  viewer: Viewer,
  id: ModelAccountId,
): Promise<AccountRow | undefined> {
  const [row] = await tx
    .select(columns)
    .from(modelAccount)
    .where(ofCompany(viewer, id))
    .for('update')
  return row === undefined ? undefined : AccountRow.parse(row)
}

/** Makes a second write on one queue wait for the first (code C65): its positions are counted here. */
export async function lockQueue(
  tx: CommandTx,
  queue: { companyId: CompanyId; personId: PersonId | null; provider: string },
) {
  await transactionLock(
    tx,
    `conexus.model-queue:${queue.companyId}:${queue.personId ?? ''}:${queue.provider}`,
  )
}

export function ofQueue(queue: {
  companyId: CompanyId
  personId: PersonId | null
  provider: string
}) {
  return and(
    eq(modelAccount.companyId, queue.companyId),
    queue.personId === null
      ? isNull(modelAccount.personId)
      : eq(modelAccount.personId, queue.personId),
    eq(modelAccount.provider, queue.provider),
  )
}

export type NewAccount = {
  owner: Owner
  kind: AccountKind
  provider: ProviderId
  label: string
  credential: Credential
  hint: string | null
  attemptKey: string
}

/**
 * Seals the credential to its new row and writes it at the end of its queue, under the queue's lock
 * the caller holds (decision 0049): nothing is called, linking only seals and keeps (founder, C3).
 */
export async function insertAccount(
  deps: Deps,
  tx: CommandTx,
  viewer: Viewer,
  account: NewAccount,
): Promise<ModelAccountId> {
  const personId = account.owner === 'company' ? null : viewer.person.id
  const queue = { companyId: viewer.companyId, personId, provider: account.provider }
  await lockQueue(tx, queue)
  const [last] = await tx
    .select({ position: max(modelAccount.position) })
    .from(modelAccount)
    .where(ofQueue(queue))
  const id = ModelAccountId.parse(randomUUID())
  const sealed = seal(
    deps.sealKeys,
    sealContext({ ...queue, id, kind: account.kind }),
    account.credential,
  )
  await tx.insert(modelAccount).values({
    id,
    ...queue,
    kind: account.kind,
    label: account.label,
    position: last?.position === null || last === undefined ? 0 : last.position + 1,
    state: 'ready',
    sealed: Buffer.from(sealed.blob),
    keyId: sealed.keyId,
    hint: account.hint,
    linkedBy: viewer.person.id,
    linkedAt: sql`statement_timestamp()`,
    revision: 1,
    attemptKey: account.attemptKey,
  })
  return id
}

export function sealContext(row: {
  id: ModelAccountId | SignInId
  companyId: CompanyId
  personId: PersonId | null
  kind: string
  provider: string
}) {
  return {
    purpose: 'model-account',
    rowId: row.id,
    companyId: row.companyId,
    personId: row.personId,
    kind: row.kind,
    provider: row.provider,
  } as const
}

const Sealed = z.object({ sealed: z.instanceof(Buffer), key_id: z.string().min(1) })

/**
 * An account's sealed credential, through the one function that hands it out (Grant A); an
 * account removed meanwhile is not found.
 */
export async function sealedOf(tx: ReadTx, id: ModelAccountId | SignInId) {
  const result = await tx.execute(sql`select sealed, key_id from builder.sealed_of(${id})`)
  if (result.rows[0] === undefined) throw new Failure('NOT_FOUND')
  const found = Sealed.parse(result.rows[0])
  return { keyId: found.key_id, blob: found.sealed }
}

/** The credential sealed in an account, opened under its seal context. */
export async function credentialOf(
  deps: { sealKeys: SealKeys },
  tx: ReadTx,
  row: Parameters<typeof sealContext>[0],
) {
  return open(deps.sealKeys, sealContext(row), await sealedOf(tx, row.id))
}

/**
 * The visible account, held, and the check for its owner: a member asking for the company's, or
 * anyone for an account that is not there or not theirs, gets the same not-found (security S10).
 * The caller opened the transaction with `manageOwnModelAccounts`, which holds the membership.
 */
export async function heldFor(
  tx: CommandTx,
  proof: MemberProof,
  viewer: Viewer,
  id: ModelAccountId,
) {
  const row = await lockedRow(tx, viewer, id)
  if (row === undefined) return undefined
  refuseUnlessMay(proof, ownerOf(row))
  return row
}
