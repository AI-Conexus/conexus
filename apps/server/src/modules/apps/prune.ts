import type { AppVersionId, CompanyId, ProjectId } from '@conexus/contracts'
import { appWorkerOf, AppVersionId as VersionId } from '@conexus/contracts'
import { and, desc, eq, inArray, notExists, notInArray } from 'drizzle-orm'
import type { CloudflareApps } from '../../infra/cloudflare/cloudflare.ts'
import { removeWorkers } from '../../infra/cloudflare/cloudflare.ts'
import type { CommandTx, Database, Scope } from '../../infra/database/database.ts'
import type { FailureLog } from '../../infra/failure.ts'
import { app, appVersion, blob, versionFile } from './schema.ts'

/** The versions kept besides the Prévia's and the published one, so Publicar has somewhere to go (founder, 6C). */
const KEPT_OLD_VERSIONS = 3

type Ids = { companyId: CompanyId; projectId: ProjectId }

/**
 * Marks for the prune, in the transaction that put a new version in the Prévia: every failed
 * version, and the ready ones past the newest three other than those in `keep` (the new version and
 * the published one, however old). A version being sent stays.
 */
export async function markPrune(tx: CommandTx, input: Ids & { keep: readonly AppVersionId[] }) {
  const kept = await tx
    .select({ id: appVersion.id })
    .from(appVersion)
    .where(
      and(
        eq(appVersion.projectId, input.projectId),
        eq(appVersion.state, 'ready'),
        notInArray(appVersion.id, [...input.keep]),
      ),
    )
    .orderBy(desc(appVersion.number))
    .limit(KEPT_OLD_VERSIONS)
  await tx
    .update(appVersion)
    .set({ state: 'pruning' })
    .where(
      and(
        eq(appVersion.projectId, input.projectId),
        inArray(appVersion.state, ['ready', 'failed']),
        notInArray(appVersion.id, [...input.keep, ...kept.map(({ id }) => id)]),
      ),
    )
}

/**
 * Removes the company's bytes no version names any more, in two statements whatever their number.
 * Locking them first waits out a send that is naming one and keeps a new file from naming one
 * until this transaction ends; the delete then reads every file committed before (decision 0012).
 */
export async function deleteUnusedBlobs(tx: CommandTx, companyId: CompanyId, shas: string[]) {
  const candidates = [...new Set(shas)].sort()
  if (candidates.length === 0) return
  const ofCandidates = and(eq(blob.companyId, companyId), inArray(blob.sha256, candidates))
  await tx
    .select({ sha256: blob.sha256 })
    .from(blob)
    .where(ofCandidates)
    .orderBy(blob.sha256)
    .for('update')
  const named = tx
    .select({ sha256: versionFile.sha256 })
    .from(versionFile)
    .where(and(eq(versionFile.companyId, blob.companyId), eq(versionFile.sha256, blob.sha256)))
  await tx.delete(blob).where(and(ofCandidates, notExists(named)))
}

/** Deletes the versions' rows, their files with them, then the bytes nothing names any more. */
async function deleteVersionRows(tx: CommandTx, companyId: CompanyId, ids: string[]) {
  if (ids.length === 0) return
  const files = await tx
    .select({ sha256: versionFile.sha256 })
    .from(versionFile)
    .where(inArray(versionFile.versionId, ids))
  await tx.delete(appVersion).where(inArray(appVersion.id, ids))
  await deleteUnusedBlobs(
    tx,
    companyId,
    files.map(({ sha256 }) => sha256),
  )
}

export type PruneDeps = {
  database: Database
  cloudflare: CloudflareApps
  log: FailureLog
  /** Only a test passes it; `PRUNE_BUDGET_MS` otherwise. */
  pruneBudgetMs?: number
}

/**
 * How long a send's answer waits for its prune's Cloudflare calls, inside the screen's deadline
 * (code C57); what it leaves is pruned by the next send.
 */
const PRUNE_BUDGET_MS = 10_000

/**
 * The prune the send marked, with no transaction open for Cloudflare (data D22): each version's
 * Worker first, then its rows; a version whose Worker stays keeps its mark for the next prune.
 */
export async function prune(deps: PruneDeps, input: Ids & { scope: Scope }): Promise<void> {
  const marked = await deps.database.read(input.scope, (tx) =>
    tx
      .select({ id: appVersion.id })
      .from(appVersion)
      .where(and(eq(appVersion.projectId, input.projectId), eq(appVersion.state, 'pruning'))),
  )
  if (marked.length === 0) return
  const { removed, left } = await removeWorkers(
    deps.cloudflare,
    marked.map(({ id }) => VersionId.parse(id)),
    appWorkerOf,
    AbortSignal.timeout(deps.pruneBudgetMs ?? PRUNE_BUDGET_MS),
  )
  await deps.database.command(input.scope, async (tx) => {
    // The app's row first, as every write to its versions takes it (code C65).
    await tx.select().from(app).where(eq(app.projectId, input.projectId)).for('update')
    await deleteVersionRows(tx, input.companyId, removed)
  })
  const { companyId, projectId } = input
  deps.log.info({ companyId, projectId, pruned: removed.length, left }, 'APP_VERSION_PRUNED')
}
