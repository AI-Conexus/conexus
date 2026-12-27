import type { Dataset } from '@conexus/app-contract'
import { Manifest } from '@conexus/app-contract'
import { ProjectId } from '@conexus/contracts'
import { and, eq } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { CompanyScope, DatabaseUrl } from '../../infra/database/database.ts'
import type { AppDatabaseDeps } from './app-database.ts'
import { dataSetOf } from './data-set.ts'
import { app, appVersion } from './tables.ts'

/** One lake table that one app's versions read, by the alias they read it by. */
type PlannedDataset = Readonly<{ projectId: ProjectId; dataset: Dataset }>

/** What a round of the lake publishes to the company's apps, and the publisher it does it as. */
export type Publications = Readonly<{
  database: DatabaseUrl
  datasets: readonly PlannedDataset[]
}>

/** Whose versions a round of the lake publishes to, given the lake tables it carries; null when none. */
export type PublicationsOf = (
  at: CompanyScope,
  tables: readonly string[],
) => Promise<Publications | null>

/**
 * Every lake table of `tables` that an app reads, changed in the round or not, as the union of the
 * Prévia's and the published version (card D1); only apps whose schema and logins exist, of live
 * Projetos, in a company whose database has its host.
 */
export async function publicationsOf(
  deps: Pick<AppDatabaseDeps, 'database' | 'projects' | 'companyPostgres'>,
  at: CompanyScope,
  tables: readonly string[],
): Promise<Publications | null> {
  const { companyId } = at
  const found = await deps.database.read(at, async (tx) => {
    const ready = await deps.projects.readyDatabaseOf(tx, companyId)
    if (ready?.host == null) return null
    const live = alias(appVersion, 'live')
    const published = alias(appVersion, 'published')
    const rows = await tx
      .select({ projectId: app.projectId, live: live.manifest, published: published.manifest })
      .from(app)
      .leftJoin(live, eq(live.id, app.liveVersionId))
      .leftJoin(published, eq(published.id, app.publishedVersionId))
      .where(and(eq(app.companyId, companyId), eq(app.databaseReady, true)))
    const apps = rows.map((row) => ({ ...row, projectId: ProjectId.parse(row.projectId) }))
    const ids = apps.map((row) => row.projectId)
    const names = await deps.projects.liveProjectNamesOf(tx, { companyId, ids })
    return { host: ready.host, datasets: apps.flatMap((row) => plannedOf(row, names, tables)) }
  })
  if (found === null || found.datasets.length === 0) return null
  const database = await deps.companyPostgres.publishAddress(found.host, companyId)
  return { database, datasets: found.datasets }
}

/** The tables of `tables` one app's versions read, when its Projeto is live. */
function plannedOf(
  row: Readonly<{ projectId: ProjectId; live: unknown; published: unknown }>,
  names: ReadonlyMap<ProjectId, unknown>,
  tables: readonly string[],
): PlannedDataset[] {
  const { projectId } = row
  if (!names.has(projectId)) return []
  const read = dataSetOf(manifestOf(row.live), manifestOf(row.published))
  // A send and a publish refuse a name over two tables under the app's lock, so none is here.
  if (read.kind === 'CHANGED') return []
  const datasets = [...read.set.values()].filter((dataset) => tables.includes(dataset.table))
  return datasets.map((dataset) => ({ projectId, dataset }))
}

function manifestOf(stored: unknown): Manifest | null {
  return stored === null ? null : Manifest.parse(stored)
}
