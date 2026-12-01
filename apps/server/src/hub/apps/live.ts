import { Manifest } from '@conexus/app-contract'
import type {
  AppVersion,
  CompanyId,
  OfProject,
  Person,
  PersonId,
  ProjectId,
} from '@conexus/hub-api'
import { ProjectId as ProjectIdSchema } from '@conexus/hub-api'
import { and, eq } from 'drizzle-orm'
import type { CommandTx, ReadTx } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { Failure } from '../../platform/failure.ts'
import { recordAdmin } from '../audit/public.ts'
import type { IdentityPorts } from '../identity/public.ts'
import type { LakeTablesOf } from './data-check.ts'
import { checkData } from './data-check.ts'
import { askedReach, judgeReach, presentUnlessReadsAll, reachFailureOf } from './data-reach.ts'
import type { SendDeps } from './send.ts'
import { liveProject } from './send.ts'
import { app } from './tables.ts'
import { keptVersionOf, lockApp, manifestAt, versionView } from './versions.ts'

/**
 * What the connectors lack at the Projeto for the connectors and operations a manifest declares
 * (grants.ts).
 */
export type Ungranted = (
  tx: ReadTx,
  ids: OfProject,
  declared: NonNullable<Manifest['connectors']>,
  by: PersonId,
) => Promise<
  readonly {
    connector: string
    operation: string | null
    reason: 'NOT_GRANTED' | 'NOT_IN_ROLE'
    label?: string
  }[]
>

export type PublishInput = {
  companyId: CompanyId
  projectId: ProjectId
  number: number
  by: PersonId
}

/**
 * Closes the Projeto's open request once another version, or the one asked, is published
 * (step 24.3.4).
 */
export type CloseRequests = (tx: CommandTx, input: PublishInput) => Promise<void>

/** A publish and the app's catalog as it was read before the transaction (data-reach.ts). */
export type Publishing = PublishInput & { present: readonly string[] | undefined }

export type PublishDeps = {
  identity: Pick<IdentityPorts, 'mayReadTables'>
  lakeTablesOf: LakeTablesOf
  ungranted: Ungranted
  closeRequests: CloseRequests
  log: FailureLog
}

/**
 * Refuses a version `by` cannot answer for: a connector the Projeto lacks, an operation or a table
 * `by` does not reach, data that cannot stand beside `other`'s, or a name in the app's database
 * beyond `by`'s reach, which the version's code would read. `present` was read before the manifests
 * this compares it with: a round makes a table only for a name a manifest declares then, and who
 * does not reach a newly declared one is refused here all the same.
 */
async function refuseUnreached(
  tx: ReadTx,
  deps: Pick<PublishDeps, 'identity' | 'lakeTablesOf' | 'ungranted'>,
  input: OfProject & {
    by: PersonId
    version: Manifest
    other: Manifest | null
    present: readonly string[] | undefined
  },
): Promise<void> {
  const { companyId, projectId, by, version, other, present } = input
  function notReached(details: Record<string, string>, operation: string): Failure {
    return new Failure('NOT_IN_ROLE', { details, named: { operation } })
  }
  const [lacking] = await deps.ungranted(tx, { companyId, projectId }, version.connectors ?? [], by)
  if (lacking !== undefined) {
    const details = { connector: lacking.connector, operation: lacking.operation ?? '' }
    if (lacking.reason === 'NOT_IN_ROLE')
      throw notReached(details, lacking.label ?? lacking.operation ?? '')
    throw new Failure('CONNECTOR_NOT_GRANTED', { details })
  }
  const data = await checkData(tx, deps, { companyId, by, version, other })
  if (data.kind === 'REFUSED') {
    const { kind: _, ...named } = data.cause
    if (data.failure === 'NOT_IN_ROLE') throw notReached(named, named.table)
    throw new Failure(data.failure, { details: named })
  }
  const who = { companyId, projectId, personId: by }
  const asked = await askedReach(tx, deps, { ...who, incoming: version })
  const failure = reachFailureOf(judgeReach(asked, present))
  if (failure !== undefined) throw new Failure(failure, { details: { companyId, projectId } })
}

/**
 * The app is locked first, before the request `closeRequests` holds, the order a decision keeps too
 * (code C65).
 */
export async function publishIn(
  tx: CommandTx,
  deps: PublishDeps,
  input: Publishing,
): Promise<AppVersion> {
  const { companyId, projectId, number, present } = input
  const held = await lockApp(tx, input)
  const row = await keptVersionOf(tx, input)
  if (row === undefined) throw new Failure('APP_VERSION_NOT_FOUND', { details: { number } })
  const version = Manifest.parse(row.manifest)
  const other = await manifestAt(tx, projectId, 'live')
  const checked = { companyId, projectId, by: input.by, version, other, present }
  await refuseUnreached(tx, deps, checked)
  const view = versionView(row, { ...held, publishedVersionId: row.id })
  const sameVersion = held.publishedVersionId === row.id
  if (sameVersion && held.publishedBy === input.by) return view
  // Who publishes answers for the app, also when the version was already the published one.
  await tx
    .update(app)
    .set({ publishedVersionId: row.id, publishedBy: input.by })
    .where(eq(app.projectId, projectId))
  await recordAdmin(
    tx,
    companyId,
    { personId: input.by, kind: 'MEMBER' },
    { kind: 'APP_VERSION_PUBLISHED', projectId, versionId: view.id },
  )
  if (sameVersion) return view
  await deps.closeRequests(tx, input)
  deps.log.info({ by: input.by, companyId, projectId, number }, 'APP_VERSION_PUBLISHED')
  return view
}

/**
 * Publishes a kept version, in one transaction: only the published pointer changes, so the Prévia,
 * the Builder and the data stay as they are, and a send in course neither refuses it nor is failed
 * by it. A version pruned, failed, being sent, of another Projeto or that never entered is not
 * found. A version that declares a connector the Projeto has no grant for, or an operation the kit
 * does not read, is refused before the write. Publishing the published version again only makes
 * who publishes answer for it.
 */
export async function publishVersion(
  deps: SendDeps & PublishDeps,
  input: { person: Person; companyId: CompanyId; projectId: ProjectId; number: number },
): Promise<AppVersion> {
  const { companyId, projectId, number } = input
  const who = { companyId, personId: input.person.id }
  const present = await presentUnlessReadsAll(deps, { ...who, projectOf: async () => projectId })
  return deps.identity.commandAs(who, 'publishAppVersion', async (tx) => {
    await liveProject(deps, tx, input)
    return publishIn(tx, deps, { companyId, projectId, number, by: input.person.id, present })
  })
}

/** The Projetos of the company whose published app the person answers for. */
export async function appsPublishedBy(
  tx: ReadTx,
  input: { companyId: CompanyId; personId: PersonId },
): Promise<ProjectId[]> {
  const rows = await tx
    .select({ projectId: app.projectId })
    .from(app)
    .where(and(eq(app.companyId, input.companyId), eq(app.publishedBy, input.personId)))
  return rows.map((row) => ProjectIdSchema.parse(row.projectId))
}
