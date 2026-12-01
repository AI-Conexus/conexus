import type { CallerAccess } from '@conexus/app-contract'
import type { AppEntry, AppEnvironment, CompanyId, HostLabel, PersonId } from '@conexus/hub-api'
import {
  appHostOf,
  CompanyId as CompanyIdSchema,
  HostLabel as HostLabelSchema,
  ProjectId,
  previewHostOf,
} from '@conexus/hub-api'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Database, ReadTx } from '../../platform/database.ts'
import { memberScope } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import type { IdentityPorts } from '../identity/public.ts'
import { appAccess, project } from './tables.ts'

const HostRow = z.object({ project_id: ProjectId, company_id: CompanyIdSchema })

/**
 * The Projeto and company a host names. The Hub knows no company yet, so it asks the one function
 * that reads every company's labels and answers only these two ids (migration app_grants).
 */
export async function projectOfHost(
  database: Database,
  label: HostLabel,
): Promise<{ projectId: ProjectId; companyId: CompanyId } | undefined> {
  const rows = await database.installationRead((tx) =>
    tx.execute(sql`select project_id, company_id from projects.project_of_host(${label})`),
  )
  const [row] = rows.rows.map((found) => HostRow.parse(found))
  return row === undefined ? undefined : { projectId: row.project_id, companyId: row.company_id }
}

const AppOfPerson = z.object({
  project_name: z.string().min(1),
  company_name: z.string().min(1),
  host_label: HostLabelSchema.nullable(),
})

/**
 * A Projeto's addresses: its app's host name and its Prévia's; none for a Projeto made before
 * addresses, and no Prévia's for a label that leaves no room for the mark.
 */
export function addressesOf(label: HostLabel | null, appsDomain: string) {
  const preview = label === null ? undefined : previewHostOf(label)
  return {
    address: label === null ? null : appHostOf({ label, appsDomain }),
    previewAddress: preview === undefined ? null : appHostOf({ label: preview, appsDomain }),
  }
}

/**
 * The apps a person uses, from every company, through the one function that reads their rows
 * (migration e18_app_grants): each with its company and the address it opens at. A Projeto made
 * before addresses has none to open, so it is not listed.
 */
export async function appsOfPerson(
  deps: { database: Database; appsDomain: string },
  personId: PersonId,
): Promise<AppEntry[]> {
  const rows = await deps.database.installationRead((tx) =>
    tx.execute(sql`select project_name, company_name, host_label
      from projects.apps_of_person(${personId}) order by project_name, company_name`),
  )
  return rows.rows.flatMap((found) => {
    const row = AppOfPerson.parse(found)
    if (row.host_label === null) return []
    const address = appHostOf({ label: row.host_label, appsDomain: deps.appsDomain })
    return [{ projectName: row.project_name, companyName: row.company_name, address }]
  })
}

/** Whether a person may open the Projeto's app now, and how they hold it. */
export type AppAdmission =
  | { kind: 'ADMITTED'; projectName: string; access: CallerAccess }
  | Refused
  | { kind: 'NOT_FOUND' }

type Asked = {
  personId: PersonId
  companyId: CompanyId
  projectId: ProjectId
  environment: AppEnvironment
}

/**
 * A person given the published app holds the role of their row, read now (S8); without a row, the
 * member admission's refusal stands.
 */
async function appUserOf(
  deps: { identity: IdentityPorts },
  tx: ReadTx,
  input: Asked,
  refused: Refused,
): Promise<CallerAccess | Refused> {
  const { personId, companyId, projectId } = input
  const [row] = await tx
    .select({ role: appAccess.role })
    .from(appAccess)
    .where(
      and(
        eq(appAccess.projectId, projectId),
        eq(appAccess.companyId, companyId),
        eq(appAccess.personId, personId),
      ),
    )
  if (row === undefined) return refused
  try {
    await deps.identity.admitAppUser(tx, { companyId })
  } catch (error) {
    return refusalOf(error)
  }
  return { kind: 'USER', role: row.role }
}

async function projectIn(tx: ReadTx, input: Asked, access: CallerAccess): Promise<AppAdmission> {
  const [row] = await tx
    .select({ name: project.name })
    .from(project)
    .where(
      and(
        eq(project.id, input.projectId),
        eq(project.companyId, input.companyId),
        isNull(project.deletingSince),
      ),
    )
  if (row === undefined) return { kind: 'NOT_FOUND' } as const
  return { kind: 'ADMITTED', projectName: row.name, access } as const
}

type Refused = { kind: 'REFUSED'; reason: string }

/** Admission refuses with the same not-found for every reason (S10); the log keeps which. */
function refusalOf(error: unknown): Refused {
  if (!(error instanceof Failure) || error.code !== 'NOT_FOUND') throw error
  const { reason } = error.details
  return { kind: 'REFUSED', reason: typeof reason === 'string' ? reason : 'UNKNOWN' }
}

/**
 * Admission first, then the Projeto: a person taken out, or a company being deleted, is refused
 * even for a Projeto still there; a Projeto deleted is not found for whoever may open it. A member
 * builds the app and holds every role, in the Prévia and the published app (E1, step 18); an
 * outsider of the company may still be given the published app. The Prévia and a conference also ask
 * `reachesAppData` for the app's database, in `apps/handoff.ts`: `projects` reads no manifest and no
 * lake table (code C4).
 */
export async function admitToApp(
  deps: { database: Database; identity: IdentityPorts },
  input: Asked,
): Promise<AppAdmission> {
  const who = { personId: input.personId, companyId: input.companyId }
  let refused: Refused
  try {
    return await deps.identity.readAs(who, 'readProjects', (tx) =>
      projectIn(tx, input, { kind: 'BUILDER' }),
    )
  } catch (error) {
    refused = refusalOf(error)
  }
  if (refused.reason !== 'OUTSIDER' || input.environment !== 'published') return refused
  return deps.database.read(memberScope(who), async (tx) => {
    const access = await appUserOf(deps, tx, input, refused)
    return access.kind === 'REFUSED' ? access : projectIn(tx, input, access)
  })
}

/**
 * The Projeto of the company, unless deleted or marked for deletion: what a version is sent to and
 * put back on, with the label its app's host has, none before addresses (code C4).
 */
export async function liveProjectOf(
  tx: ReadTx,
  input: { companyId: CompanyId; projectId: ProjectId },
): Promise<{ name: string; hostLabel: HostLabel | null } | undefined> {
  const [row] = await tx
    .select({ name: project.name, hostLabel: project.hostLabel })
    .from(project)
    .where(
      and(
        eq(project.id, input.projectId),
        eq(project.companyId, input.companyId),
        isNull(project.deletingSince),
      ),
    )
  if (row === undefined) return undefined
  const hostLabel = row.hostLabel === null ? null : HostLabelSchema.parse(row.hostLabel)
  return { name: row.name, hostLabel }
}

/**
 * The address label a company's live Projeto has, from an app id the Builder was given: none when
 * the id names no live Projeto of the company, or one with no address yet (code C4).
 */
export async function hostLabelOfProject(
  database: Database,
  // biome-ignore lint/plugin: the app id is the Builder's opaque key, parsed to a ProjectId here (C23)
  input: { companyId: CompanyId; appId: string },
): Promise<HostLabel | undefined> {
  const projectId = ProjectId.safeParse(input.appId)
  if (!projectId.success) return undefined
  const found = await database.read(
    { kind: 'COMPANY', companyId: input.companyId, personId: null },
    (tx) => liveProjectOf(tx, { companyId: input.companyId, projectId: projectId.data }),
  )
  return found?.hostLabel ?? undefined
}

/** The names of the company's live Projetos among `ids`, by id; a Projeto deleted or marked is left out. */
export async function liveProjectNamesOf(
  tx: ReadTx,
  input: { companyId: CompanyId; ids: readonly ProjectId[] },
): Promise<Map<ProjectId, string>> {
  if (input.ids.length === 0) return new Map()
  const rows = await tx
    .select({ id: project.id, name: project.name })
    .from(project)
    .where(
      and(
        eq(project.companyId, input.companyId),
        inArray(project.id, [...input.ids]),
        isNull(project.deletingSince),
      ),
    )
  return new Map(rows.map((row) => [ProjectId.parse(row.id), row.name]))
}
