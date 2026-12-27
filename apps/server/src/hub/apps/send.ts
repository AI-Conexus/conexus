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
} from '@conexus/contracts'
import { appLogin, appWorkerOf, AppVersionId as VersionId } from '@conexus/contracts'
import { eq } from 'drizzle-orm'
import type { CloudflareApps, WorkerFile } from '../../infra/cloudflare/cloudflare.ts'
import type { CommandTx, DatabaseUrl, ReadTx, Scope } from '../../infra/database/database.ts'
import { databaseFailure, memberScope } from '../../infra/database/database.ts'
import { Failure, logFailure } from '../../infra/failure.ts'
import type { IdentityPorts, MemberProof } from '../../platform/identity/index.ts'
import type { RecordAppRead } from './app-data-record.ts'
import type { AppDatabaseDeps } from './app-database.ts'
import { migrateApp, openAppDatabase } from './app-database.ts'
import type { LakeTablesOf } from './data-check.ts'
import { checkData } from './data-check.ts'
import { reachesAppData, reachFailureOf } from './data-reach.ts'
import { dataSetOf } from './data-set.ts'
import type { PruneDeps } from './prune.ts'
import { markPrune, prune } from './prune.ts'
import { app, appVersion } from './tables.ts'
import type { ReceivedVersion, VersionFolder } from './versions.ts'
import {
  failVersion,
  holdsClaim,
  lockApp,
  manifestAt,
  receiveVersion,
  storeAppVersion,
} from './versions.ts'

export type SendDeps = AppDatabaseDeps &
  Pick<PruneDeps, 'pruneBudgetMs'> & {
    identity: IdentityPorts
    lakeTablesOf: LakeTablesOf
    cloudflare: CloudflareApps
    /** The Registro's one writer, which the agents' reads of the app's schema leave a line through. */
    recordRead: RecordAppRead
  }

type Ids = { companyId: CompanyId; projectId: ProjectId }
type Sending = Ids & {
  personId: PersonId
  scope: Scope
  versionId: AppVersionId
  received: ReceivedVersion
}

type Admitting = Pick<SendDeps, 'identity' | 'projects'>

/**
 * The Builder turn of who is in the Projeto sends its version (step 14.1, X1), holding the
 * membership and the row in the Projeto until the send's write commits (S8); no one else sends.
 */
const SEND_ACTION = 'sendBuilderVersion'

/**
 * The live Projeto of the person the transaction admitted; one gone, marked for deletion or not
 * theirs is not found.
 */
export async function liveProject(deps: Admitting, tx: ReadTx, ids: Ids, proof: MemberProof) {
  const found = await deps.projects.liveProjectOf(tx, ids, { kind: 'PERSON', proof })
  if (found === undefined) throw new Failure('NOT_FOUND', { details: { reason: 'NO_PROJECT' } })
  return found
}

/** Admits the person of a Builder turn as a send does, holding the membership (S8), and the Projeto. */
export function sendAs<T>(
  deps: Admitting,
  input: Ids & { personId: PersonId },
  work: (tx: CommandTx, project: Awaited<ReturnType<typeof liveProject>>) => Promise<T>,
): Promise<T> {
  return deps.identity.commandAs(input, SEND_ACTION, async (tx, proof) =>
    work(tx, await liveProject(deps, tx, input, proof)),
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

/**
 * Whether neither the Projeto nor its company is deleted or marked for deletion, asked by the Hub
 * of no person: who sends is asked again when the send commits (`finish`).
 */
export async function projectLive(deps: Admitting, tx: ReadTx, ids: Ids): Promise<boolean> {
  if (await deps.identity.markedDeleting(tx, ids.companyId)) return false
  return (await deps.projects.liveProjectOf(tx, ids, { kind: 'SYSTEM' })) !== undefined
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
 * The version's lake data against the published version's, the lake and who sends it, and everything
 * the app's database holds against what who sends it reaches, for the version's code reads it all.
 */
async function admitData(deps: SendDeps, sending: Sending) {
  const { companyId, projectId, personId, received } = sending
  const version = received.manifest
  const data = await deps.database.read(sending.scope, async (tx) => {
    const other = await manifestAt(tx, projectId, 'published')
    return checkData(tx, deps, { companyId, by: personId, version, other })
  })
  if (data.kind === 'REFUSED') return data
  const reached = await reachesAppData(deps, { companyId, projectId, personId, incoming: version })
  const failure = reachFailureOf(reached)
  return failure === undefined ? data : ({ kind: 'REFUSED', failure, cause: undefined } as const)
}

/**
 * Takes out of the app's published data what neither this version nor the published one reads, and a
 * name the Prévia read from another lake table, whose rows the new version's reader may not reach;
 * the published one is read again, for a publish may have moved it since the send began.
 */
async function settleData(deps: SendDeps, sending: Sending, owner: DatabaseUrl): Promise<Prepared> {
  const { companyId, projectId, received } = sending
  const [live, published] = await deps.database.read(sending.scope, async (tx) => [
    await manifestAt(tx, projectId, 'live'),
    await manifestAt(tx, projectId, 'published'),
  ])
  const read = dataSetOf(received.manifest, published)
  if (read.kind === 'CHANGED') {
    const cause = { kind: 'data', table: read.alias } as const
    return { kind: 'FAILED', failure: 'APP_DATA_CHANGED', cause }
  }
  const aliases = [...read.set]
    .filter(([alias, { table }]) =>
      (live?.data ?? []).every((was) => was.alias !== alias || was.table === table),
    )
    .map(([alias]) => alias)
  const settled = await deps.companyPostgres.settleData(owner, { companyId, projectId }, aliases)
  switch (settled.kind) {
    case 'DONE':
      deps.log.info({ companyId, projectId, dropped: settled.dropped }, 'APP_DATA_SETTLED')
      return { kind: 'READY' }
    case 'NAME_TAKEN': {
      const cause = { kind: 'data', table: settled.alias } as const
      return { kind: 'FAILED', failure: 'APP_DATA_NAME_TAKEN', cause }
    }
    case 'REFUSED':
    case 'NO_ANSWER':
    case 'TOO_LARGE': {
      const code = settled.kind === 'REFUSED' ? settled.code : settled.kind
      deps.log.error({ companyId, projectId, code }, 'APP_DATABASE_FAILED')
      return { kind: 'FAILED', failure: 'APP_VERSION_FAILED' }
    }
    default:
      return settled satisfies never
  }
}

/**
 * Everything outside a transaction (data D22), in the order of decision 0046: the data it reads is
 * checked on the Hub's database alone; the Worker goes first, so code that does not start touches no
 * database; then the app's schema and logins, its pending migrations in one transaction, and its
 * published data. The deletion mark and the claim are read before each.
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
  const data = await admitData(deps, sending)
  if (data.kind === 'REFUSED') {
    deps.log.error({ companyId, projectId, code: data.failure, ...data.cause }, 'APP_DATA_REFUSED')
    return { kind: 'FAILED', failure: data.failure, cause: data.cause }
  }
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
    aliases: [...data.set.keys()],
  })
  if (refused !== undefined) return { kind: 'FAILED', ...refused }
  const migratedThen = await stopped()
  if (migratedThen !== undefined) return migratedThen
  return settleData(deps, sending, owner)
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
 * deletion, under the admission read again (security S8). The published version is read again under
 * the app's lock, which a publish takes too: one published since the data was settled may read one
 * of this version's names from another lake table.
 */
function finish(deps: SendDeps, sending: Sending) {
  return deps.identity.commandAs(sending, SEND_ACTION, async (tx, proof) => {
    if ((await deps.projects.liveProjectOf(tx, sending, { kind: 'PERSON', proof })) === undefined)
      return { kind: 'GONE' } as const
    const held = await lockApp(tx, sending)
    if (held.sendingVersionId !== sending.versionId) return { kind: 'LOST' } as const
    const published = await manifestAt(tx, sending.projectId, 'published')
    const read = dataSetOf(sending.received.manifest, published)
    if (read.kind === 'CHANGED') return read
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
  const sending: Sending = { personId, scope, companyId, projectId, versionId, received }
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
    finished = await finish(deps, sending)
  } catch (error) {
    await abandon(deps, sending)
    throw error
  }
  if (finished.kind === 'CHANGED') {
    await fail(deps, sending, 'APP_DATA_CHANGED')
    throw new Failure('APP_DATA_CHANGED', {
      details: { companyId, projectId, versionId },
      migration: { kind: 'data', table: finished.alias },
    })
  }
  if (finished.kind !== 'LIVE') return stop(deps, sending, finished.kind)
  deps.log.info({ by: personId, companyId, projectId, versionId }, 'APP_VERSION_LIVE')
  // The version is in the Prévia: a prune that cannot finish now is retried by the next one.
  await prune(deps, sending).catch((error: unknown) => logFailure(deps.log, databaseFailure(error)))
}
