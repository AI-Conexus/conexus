import type { Manifest } from '@conexus/app-contract'
import { APP_CALL_LIMITS, APP_COMPATIBILITY_DATE } from '@conexus/app-contract'
import type {
  AppVersionFailure,
  AppVersionId,
  AppWorker,
  CompanyId,
  MigrationCause,
  PersonId,
  ProjectId,
} from '@conexus/hub-api'
import { appLogin, appWorkerOf, AppVersionId as VersionId } from '@conexus/hub-api'
import { eq } from 'drizzle-orm'
import type { CloudflareApps, WorkerFile } from '../../platform/cloudflare.ts'
import type { CommandTx, ReadTx, Scope } from '../../platform/database.ts'
import { databaseFailure, memberScope } from '../../platform/database.ts'
import { Failure, logFailure } from '../../platform/failure.ts'
import type { IdentityPorts } from '../identity/public.ts'
import type { RecordAppRead } from './app-data-record.ts'
import type { AppDatabaseDeps } from './app-database.ts'
import { migrateApp, openAppDatabase } from './app-database.ts'
import type { PruneDeps } from './prune.ts'
import { markPrune, prune } from './prune.ts'
import { app, appVersion } from './tables.ts'
import type { ReceivedVersion, VersionFolder } from './versions.ts'
import { failVersion, holdsClaim, lockApp, receiveVersion, storeAppVersion } from './versions.ts'

export type SendDeps = AppDatabaseDeps &
  Pick<PruneDeps, 'pruneBudgetMs'> & {
    identity: IdentityPorts
    cloudflare: CloudflareApps
    /** The Registro's one writer, which the agents' reads of the app's schema leave a line through. */
    recordRead: RecordAppRead
  }

type Ids = { companyId: CompanyId; projectId: ProjectId }
type Sending = Ids & { scope: Scope; versionId: AppVersionId; received: ReceivedVersion }

type Admitting = Pick<SendDeps, 'identity' | 'projects'>

/**
 * Every member's Builder turn sends its version (step 14.1, X1), holding the membership until the
 * send's write commits (S8); no one else sends.
 */
const SEND_ACTION = 'sendBuilderVersion'

/** The live Projeto of the person the transaction admitted; one gone or marked for deletion is not found. */
export async function liveProject(deps: Admitting, tx: ReadTx, ids: Ids) {
  const found = await deps.projects.liveProjectOf(tx, ids)
  if (found === undefined) throw new Failure('NOT_FOUND', { details: { reason: 'NO_PROJECT' } })
  return found
}

/** Admits the person of a Builder turn as a send does, holding the membership (S8), and the Projeto. */
export function sendAs<T>(
  deps: Admitting,
  input: Ids & { personId: PersonId },
  work: (tx: CommandTx, project: Awaited<ReturnType<typeof liveProject>>) => Promise<T>,
): Promise<T> {
  return deps.identity.commandAs(input, SEND_ACTION, async (tx) =>
    work(tx, await liveProject(deps, tx, input)),
  )
}

/**
 * A version's Worker in the namespace, tagged with its company and Projeto (decision 0043), with the
 * CPU limit that Cloudflare enforces on every call (decision 0047, check 5).
 */
export function uploadVersion(
  cloudflare: CloudflareApps,
  input: Ids & { worker: AppWorker; manifest: Manifest; files: readonly WorkerFile[] },
) {
  return cloudflare.upload({
    worker: input.worker,
    mainModule: input.manifest.entry,
    compatibilityDate: APP_COMPATIBILITY_DATE[input.manifest.contract],
    files: input.files,
    tags: [`company-${input.companyId}`, `project-${input.projectId}`],
    cpuMs: APP_CALL_LIMITS.cpuMs,
  })
}

type Standing = 'GO' | 'LOST' | 'GONE'

/** Whether neither the Projeto nor its company is deleted or marked for deletion. */
export async function projectLive(deps: Admitting, tx: ReadTx, ids: Ids): Promise<boolean> {
  if (await deps.identity.markedDeleting(tx, ids.companyId)) return false
  return (await deps.projects.liveProjectOf(tx, ids)) !== undefined
}

/** Whether the send may go on: nothing is being deleted and the claim is still its own. */
function standing(deps: SendDeps, sending: Sending): Promise<Standing> {
  return deps.database.read(sending.scope, async (tx) => {
    if (!(await projectLive(deps, tx, sending))) return 'GONE'
    return (await holdsClaim(tx, sending)) ? 'GO' : 'LOST'
  })
}

type Prepared =
  | { kind: 'READY' }
  | { kind: 'FAILED'; failure: AppVersionFailure; cause?: MigrationCause }
  | { kind: 'STOPPED'; why: Exclude<Standing, 'GO'> }

/**
 * Everything outside a transaction (data D22), in the order of decision 0046: the Worker first, so
 * code that does not start touches no database; then the app's schema and logins, and its pending
 * migrations in one transaction. The deletion mark and the claim are read before each.
 */
async function prepare(
  deps: SendDeps,
  sending: Sending & { databaseReady: boolean },
): Promise<Prepared> {
  const { companyId, projectId, received } = sending
  async function stopped() {
    const now = await standing(deps, sending)
    return now === 'GO' ? undefined : ({ kind: 'STOPPED', why: now } as const)
  }
  const before = await stopped()
  if (before !== undefined) return before
  const worker = appWorkerOf(sending.versionId)
  const uploaded = await uploadVersion(deps.cloudflare, { ...sending, ...received, worker })
  if (uploaded.kind !== 'DONE') return { kind: 'FAILED', failure: 'APP_VERSION_FAILED' }
  if (uploaded.value === 'NOT_STARTING') {
    return { kind: 'FAILED', failure: 'APP_VERSION_NOT_STARTING' }
  }
  deps.log.info({ companyId, projectId, versionId: sending.versionId }, 'APP_VERSION_UPLOADED')
  const uploadedThen = await stopped()
  if (uploadedThen !== undefined) return uploadedThen
  const opened = await openAppDatabase(deps, sending)
  if (opened.kind === 'FAILED') return opened
  const openedThen = await stopped()
  if (openedThen !== undefined) return openedThen
  const owner = opened.owner
  const refused = await migrateApp(deps, {
    ...{ ...sending, owner, logins: appLogin(projectId) },
    manifest: received.manifest,
  })
  return refused === undefined ? { kind: 'READY' } : { kind: 'FAILED', ...refused }
}

/** A send that cannot finish leaves its version failed; the next send fails it if this cannot. */
async function fail(deps: SendDeps, sending: Sending, failure: AppVersionFailure): Promise<void> {
  await deps.database
    .command(sending.scope, (tx) =>
      failVersion(tx, { projectId: sending.projectId, versionId: sending.versionId, failure }),
    )
    .catch((error: unknown) => logFailure(deps.log, databaseFailure(error)))
}

/**
 * A send that cannot go on: its version fails and frees the claim now, not when the claim ends
 * (code C65), and its Worker, if one was uploaded, goes now, for no prune of it may come.
 */
async function abandon(deps: SendDeps, sending: Sending): Promise<void> {
  await fail(deps, sending, 'APP_VERSION_FAILED')
  await deps.cloudflare.remove(appWorkerOf(sending.versionId))
}

/** Ends a send another act overtook: a deletion of its Projeto, or a send that took its claim. */
async function stop(deps: SendDeps, sending: Sending, why: 'LOST' | 'GONE'): Promise<never> {
  await abandon(deps, sending)
  const { companyId, projectId } = sending
  if (why === 'GONE') throw new Failure('NOT_FOUND', { details: { reason: 'DELETING' } })
  throw new Failure('APP_VERSION_FAILED', {
    details: { companyId, projectId, reason: 'CLAIM_LOST' },
  })
}

/**
 * Puts the version in the Prévia if the send still holds the claim and the Projeto is not marked for
 * deletion, under the admission read again (security S8).
 */
function finish(deps: SendDeps, sending: Sending & { personId: PersonId }) {
  return deps.identity.commandAs(sending, SEND_ACTION, async (tx) => {
    if ((await deps.projects.liveProjectOf(tx, sending)) === undefined)
      return { kind: 'GONE' } as const
    const held = await lockApp(tx, sending)
    if (held.sendingVersionId !== sending.versionId) return { kind: 'LOST' } as const
    await tx.update(appVersion).set({ state: 'ready' }).where(eq(appVersion.id, sending.versionId))
    await tx
      .update(app)
      .set({
        liveVersionId: sending.versionId,
        sendingVersionId: null,
        claimedUntil: null,
        databaseReady: true,
      })
      .where(eq(app.projectId, sending.projectId))
    const keep =
      held.publishedVersionId === null
        ? [sending.versionId]
        : [sending.versionId, VersionId.parse(held.publishedVersionId)]
    await markPrune(tx, { ...sending, keep })
    return { kind: 'LIVE' } as const
  })
}

/**
 * Sends a Builder turn's version of a Projeto's app under the number the turn saved it as: a first
 * transaction stores it and takes the claim, the Worker and the database are prepared with none
 * open, and a second puts it in the Prévia (data D22). A death in the middle leaves the pointer as it
 * was (code C65).
 */
export async function sendVersion(
  deps: SendDeps,
  input: Ids & {
    personId: PersonId
    number: number
    attemptKey: string
  } & VersionFolder,
): Promise<void> {
  const received = receiveVersion(input)
  const { personId, companyId, projectId } = input
  const scope = memberScope({ companyId, personId })
  const stored = await sendAs(deps, input, async (tx) => {
    return storeAppVersion({
      tx,
      ids: { companyId, projectId },
      sentBy: personId,
      received,
      attemptKey: input.attemptKey,
      number: input.number,
    })
  })
  const versionId = stored.version.id
  const sending: Sending = { scope, companyId, projectId, versionId, received }
  deps.log.info({ by: personId, companyId, projectId, versionId }, 'APP_VERSION_RECEIVED')
  // A throw on the way (the Hub's database, Neon refusing its key) abandons the send as well.
  const prepared = await prepare(deps, { ...sending, databaseReady: stored.databaseReady }).catch(
    async (error: unknown) => {
      await abandon(deps, sending)
      throw error
    },
  )
  if (prepared.kind === 'FAILED') {
    await fail(deps, sending, prepared.failure)
    throw new Failure(prepared.failure, {
      details: { companyId, projectId, versionId },
      migration: prepared.cause,
    })
  }
  if (prepared.kind === 'STOPPED') return stop(deps, sending, prepared.why)
  let finished: Awaited<ReturnType<typeof finish>>
  try {
    finished = await finish(deps, { ...sending, personId })
  } catch (error) {
    await abandon(deps, sending)
    throw error
  }
  if (finished.kind !== 'LIVE') return stop(deps, sending, finished.kind)
  deps.log.info({ by: personId, companyId, projectId, versionId }, 'APP_VERSION_LIVE')
  // The version is in the Prévia: a prune that cannot finish now is retried by the next one.
  await prune(deps, sending).catch((error: unknown) => logFailure(deps.log, databaseFailure(error)))
}
