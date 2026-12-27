import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { Manifest } from '@conexus/app-contract'
import {
  AppVersion,
  CompanyId,
  dataSchema,
  PersonId,
  PreviewData,
  ProjectId,
  publishLogin,
  RunId,
} from '@conexus/contracts'
import { z } from 'zod'
import { copyOf, tableOf } from '../../modules/lakehouse/ingestion/test-lake-tables.ts'
import { memberOn, plantCompany } from '../../platform/identity/test-library.ts'
import type { Hub, Person } from '../../testing/test-hub.ts'
import { ANA_OWNER, BRUNO, call, hubWithLog, personOn, post } from '../../testing/test-hub.ts'
import { queryAsLogin } from './postgres/test-app-logins.ts'
import { createCompanyDatabase } from './postgres/test-company-postgres.ts'

import type { Folder } from './test-version-folder.ts'
import { folder, MIGRATION } from './test-version-folder.ts'

export type { Folder }
export { folder, MIGRATION }

/**
 * Empresa A with Ana its owner, Bruno a developer she gave the Projeto Pedidos to, and Pedidos, whose
 * company database is one of the test server, as Neon would give it: a send there saves a version and reaches the app.
 */
export async function companyForVersions(t: TestContext) {
  const hub = await hubWithLog(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = CompanyId.parse(await plantCompany(hub.test, ana.id, 'Empresa A', 'empresa-a'))
  const bruno = await memberOn(hub, companyId, BRUNO, 'developer')
  const projects = `/api/companies/${companyId}/projects`
  const made = await post(hub, ana, projects, { name: 'Pedidos' })
  const projectId = String(Object(made.json()).project.id)
  /** Ana gives Pedidos to a developer. */
  async function give(person: Person) {
    const shared = await call(hub, ana, 'PUT', `${projects}/${projectId}/people/${person.id}`)
    assert.equal(shared.statusCode, 204, shared.body)
  }
  await give(bruno)
  /** A developer of the company Ana gave Pedidos to. */
  async function developerOn(person: { name: string; email: string }) {
    const made = await memberOn(hub, companyId, person, 'developer')
    await give(made)
    return made
  }
  const [neonProject] = hub.neon.projects()
  if (neonProject === undefined) throw new Error('no company database')
  const owner = await createCompanyDatabase(t)
  hub.neon.ownedBy(neonProject.id, owner)
  const versions = `${projects}/${projectId}/versions`
  return { t, hub, ana, bruno, companyId, projectId, owner, projects, versions, give, developerOn }
}

/**
 * A table of the company's lake, as the copy of a Sankhya connection marked it, its columns in the
 * source's spelling: of the connection given, or of a new one.
 */
export async function plantLakeTable(
  subject: { hub: Hub; companyId: string; ana: Person },
  name: string,
  columns: readonly string[],
  connectionId?: string,
) {
  const { hub, companyId, ana } = subject
  const connection = connectionId ?? randomUUID()
  if (connectionId === undefined) {
    await hub.test.asOwner(
      `insert into connectors.connection(id, company_id, connector_id, name, connector_version, state,
         sealed, key_id, linked_by, linked_at, attempt_key)
       values ($1, $2, 'sankhya', $3, '1.0.0', 'ACTIVE', '\\x01', 'k1', $4, now(), $3)`,
      [connection, companyId, name, ana.id],
    )
  }
  await hub.test.asOwner(copyOf(companyId, 'sankhya', connection))
  const marked = columns.map((column) => ({
    name: column.toUpperCase(),
    type: 'integer',
    description: null,
  }))
  const tableId = randomUUID()
  await hub.test.asOwner(
    tableOf(tableId, companyId, connection, 'TGFCAB', name, JSON.stringify(marked)),
  )
  return { tableId, connectionId: connection }
}

/** Where a send goes: a Projeto of a company. */
type Subject = { t: TestContext; hub: Hub; projects: string; projectId: string }

/** What a send said: the version it saved and whether, and how, it reached the app. */
export type Turned = {
  number: number | undefined
  preview: PreviewData | undefined
  /** The preview as the Hub tells it, to search for what must never be in it. */
  raw: string
}

/** The companies' id in the Projetos' URL the subject names (`/api/companies/<id>/projects`). */
function companyOf(projects: string): CompanyId {
  return CompanyId.parse(projects.split('/')[3])
}

/** The turns each Projeto has sent: the Builder's own count of its versions, which a prune does not reset. */
const sent = new Map<string, number>()

/**
 * Sends a version as the person, through the apps' door a Builder turn's end calls
 * (`sendFromBuilder`), as the next number of the Projeto.
 */
export async function send(
  subject: Subject,
  person: Person,
  version: Folder = folder(),
  options: { projectId?: string } = {},
): Promise<Turned> {
  const { hub } = subject
  const projectId = ProjectId.parse(options.projectId ?? subject.projectId)
  const number = (sent.get(projectId) ?? 0) + 1
  sent.set(projectId, number)
  const result = await hub.apps.sendFromBuilder({
    ...{ companyId: companyOf(subject.projects), projectId, personId: PersonId.parse(person.id) },
    ...{
      runId: RunId.parse(randomUUID()),
      number,
      folder: { manifest: Manifest.parse(version.manifest), files: version.files },
    },
  })
  // As the stream said it: JSON drops the keys that are `undefined`.
  const raw = JSON.stringify(result)
  const preview = result === undefined ? undefined : PreviewData.parse(JSON.parse(raw))
  return { number: preview === undefined ? undefined : number, preview, raw }
}

/** The Projeto's versions as its owner lists them on the Versões tab, newest first. */
export async function listed(
  subject: Pick<Subject, 'hub' | 'projects' | 'projectId'> & { ana: Person },
  projectId = subject.projectId,
): Promise<AppVersion[]> {
  const read = await call(
    subject.hub,
    subject.ana,
    'GET',
    `${subject.projects}/${projectId}/versions`,
  )
  assert.equal(read.statusCode, 200, read.body)
  return z.array(AppVersion).parse(Object(read.json()).versions)
}

/** The listed version the Builder saved as `number`. */
export async function versionNumbered(
  subject: Parameters<typeof listed>[0],
  number: number | undefined,
  projectId = subject.projectId,
): Promise<AppVersion> {
  const found = (await listed(subject, projectId)).find((version) => version.number === number)
  assert.ok(found !== undefined, `version ${number} is listed`)
  return found
}

/**
 * A version of the Projeto planted in the database as another Hub, or the Hub before a lost disk,
 * left it: `sending` holds the Projeto's claim for `claim` (an interval, past when negative).
 */
export async function plantVersion(
  subject: Pick<Subject, 'hub' | 'projectId'> & { companyId: string; ana: Person },
  version: { id: string; number: number } & (
    | { state: 'ready' }
    | { state: 'sending'; claim: string }
  ),
) {
  const { hub, projectId, companyId } = subject
  await hub.test.asOwner(
    'insert into apps.app (project_id, company_id) values ($1, $2) on conflict do nothing',
    [projectId, companyId],
  )
  await hub.test.asOwner(
    `insert into apps.app_version (id, company_id, project_id, number, state, manifest, digest,
       sent_by, attempt_key, created_at)
     values ($1, $2, $3, $4, $5, '{}', repeat('0', 64), $6, $1, now())`,
    [version.id, companyId, projectId, version.number, version.state, subject.ana.id],
  )
  if (version.state !== 'sending') return
  await hub.test.asOwner(
    `update apps.app set sending_version_id = $1, claimed_until = now() + $2::interval
      where project_id = $3`,
    [version.id, version.claim, projectId],
  )
}

/** The tables of the app's published data after `made` is added, made as the lake's task makes them: by the publisher. */
export async function publishedTables(
  subject: Awaited<ReturnType<typeof companyForVersions>>,
  ...made: string[]
) {
  const id = ProjectId.parse(subject.projectId)
  const { owner, companyId, hub } = subject
  const schema = `"${dataSchema(id)}"`
  function asPublisher(text: string) {
    return queryAsLogin(owner, publishLogin(companyId), hub.config.appLoginKey, text)
  }
  for (const table of made) await asPublisher(`create table ${schema}.${table} (v int)`)
  const rows = await asPublisher(
    `select tablename from pg_tables where schemaname = '${dataSchema(id)}' order by 1`,
  )
  return rows.map((row) => row.tablename)
}
