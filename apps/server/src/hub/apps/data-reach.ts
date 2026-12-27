import type { Manifest } from '@conexus/app-contract'
import type { CompanyId, PersonId, ProjectId } from '@conexus/contracts'
import { dataSchema } from '@conexus/contracts'
import type { ReadTx } from '../../infra/database/database.ts'
import { NEON_CALL_BUDGET_MS } from '../../infra/neon/neon.ts'
import type { IdentityPorts } from '../../platform/identity/index.ts'
import { readsTable, speakerOf } from '../../platform/identity/index.ts'
import type { AppDatabaseDeps } from './app-database.ts'
import { readAppData } from './app-database.ts'
import type { LakeTablesOf } from './data-check.ts'
import { manifestAt } from './versions.ts'

type ReachDeps = AppDatabaseDeps & {
  identity: Pick<IdentityPorts, 'mayReadTables'>
  lakeTablesOf: LakeTablesOf
}

type Asking = { companyId: CompanyId; projectId: ProjectId; personId: PersonId }

/**
 * The names of the app's published data its run login reaches now: the catalog of `dados_<id>`, as
 * the read login sees it, for a round may write, and only a send drops, what no version reads; none
 * before the app has a database, and no answer when the database gives none. Outside any
 * transaction (data D22).
 */
async function presentNamesOf(
  deps: AppDatabaseDeps,
  { companyId, projectId, personId }: Asking,
): Promise<string[] | undefined> {
  const read = await readAppData(deps, {
    scope: { companyId, personId },
    projectId,
    statement: {
      text: 'SELECT tablename FROM pg_tables WHERE schemaname = $1',
      values: [dataSchema(projectId)],
    },
    signal: AbortSignal.timeout(NEON_CALL_BUDGET_MS),
  })
  if (read.kind === 'ROWS') return read.rows.map(([name]) => String(name))
  return read.kind === 'FAILED' && read.code === 'APP_DATA_NO_APP' ? [] : undefined
}

/** What a person reaches of the lake data an app's versions name: every table, or those names. */
export type AskedReach = Readonly<
  { kind: 'ALL' } | { kind: 'DECLARED'; aliases: readonly string[] } | { kind: 'NONE' }
>

/**
 * Whether the person reads every lake table the Prévia's version, the published one and `incoming`
 * name (card D1); a table the lake no longer marks is read only by who reads every table.
 */
export async function askedReach(
  tx: ReadTx,
  deps: Pick<ReachDeps, 'identity' | 'lakeTablesOf'>,
  input: Asking & { incoming?: Manifest },
): Promise<AskedReach> {
  const { companyId, projectId, personId, incoming } = input
  const reader = await speakerOf(tx, companyId, personId)
  if (reader === undefined) return { kind: 'NONE' }
  const who = { companyId, personId, role: reader.role }
  if ((await deps.identity.mayReadTables(tx, who, [])).kind === 'ALL') return { kind: 'ALL' }
  const versions = [
    await manifestAt(tx, projectId, 'live'),
    await manifestAt(tx, projectId, 'published'),
    incoming,
  ]
  const datasets = versions.flatMap((version) => version?.data ?? [])
  const names = [...new Set(datasets.map(({ table }) => table))]
  const lake = await deps.lakeTablesOf(tx)
  const ids = lake.filter(({ name }) => names.includes(name)).map(({ id }) => id)
  const read = await deps.identity.mayReadTables(tx, who, ids)
  if (ids.length !== names.length || !ids.every((id) => readsTable(read, id))) {
    return { kind: 'NONE' }
  }
  return { kind: 'DECLARED', aliases: datasets.map(({ alias }) => alias) }
}

export type Reached = 'REACHED' | 'NOT_REACHED' | 'SILENT'

/**
 * Whether everything the app's database holds is within the person's reach: `present` is the
 * catalog's answer, none when the database gave none or nobody asked it.
 */
export function judgeReach(asked: AskedReach, present: readonly string[] | undefined): Reached {
  switch (asked.kind) {
    case 'ALL':
      return 'REACHED'
    case 'NONE':
      return 'NOT_REACHED'
    case 'DECLARED':
      if (present === undefined) return 'SILENT'
      return present.every((name) => asked.aliases.includes(name)) ? 'REACHED' : 'NOT_REACHED'
    default:
      return asked satisfies never
  }
}

/**
 * Whether the person reaches everything the app's run login reaches. The app's code runs as one
 * login for whoever opens it, so the Hub's admission is the only place a person can be held to the
 * grants (Metabase holds native SQL to the whole database the same way).
 */
export async function reachesAppData(
  deps: ReachDeps,
  input: Asking & { incoming?: Manifest },
): Promise<Reached> {
  const { companyId, projectId, personId, incoming } = input
  const asked = await deps.database.read({ kind: 'COMPANY', companyId, personId }, (tx) =>
    askedReach(tx, deps, { companyId, projectId, personId, incoming }),
  )
  return judgeReach(
    asked,
    asked.kind === 'DECLARED' ? await presentNamesOf(deps, input) : undefined,
  )
}

/** The failure a send or a publish refuses with; none when everything is reached. */
export function reachFailureOf(reached: Reached) {
  switch (reached) {
    case 'REACHED':
      return undefined
    case 'NOT_REACHED':
      return 'APP_DATA_NOT_REACHED'
    case 'SILENT':
      return 'APP_DATABASE_UNAVAILABLE'
    default:
      return reached satisfies never
  }
}

/**
 * The app's catalog as a publish compares it, read before its transaction (data D22): none for who
 * reads every table, who is compared with nothing, and for who is no member, whom the command
 * refuses.
 */
export async function presentUnlessReadsAll(
  deps: ReachDeps,
  input: {
    companyId: CompanyId
    personId: PersonId
    projectOf: () => Promise<ProjectId | undefined>
  },
): Promise<string[] | undefined> {
  const { companyId, personId } = input
  const scope = { kind: 'COMPANY', companyId, personId } as const
  const readsAll = await deps.database.read(scope, async (tx) => {
    const reader = await speakerOf(tx, companyId, personId)
    if (reader === undefined) return true
    const who = { companyId, personId, role: reader.role }
    return (await deps.identity.mayReadTables(tx, who, [])).kind === 'ALL'
  })
  if (readsAll) return undefined
  const projectId = await input.projectOf()
  if (projectId === undefined) return undefined
  return presentNamesOf(deps, { companyId, projectId, personId })
}
