import { APP_CALL_LIMITS } from '@conexus/app-contract'
import type {
  AppRows,
  AppTableName,
  AppTableSummary,
  AppTables,
  CompanyAppTables,
  CompanyId,
  Person,
} from '@conexus/hub-api'
import { ProjectId } from '@conexus/hub-api'
import { and, eq } from 'drizzle-orm'
import { Failure } from '../../platform/failure.ts'
import { appRowsOf } from './app-rows.ts'
import type { AppReadInput, AppTable } from './app-tables.ts'
import { appTablesOf, rowCountsOf } from './app-tables.ts'
import type { SendDeps } from './send.ts'
import { liveProject } from './send.ts'
import { app } from './tables.ts'

export type AppDataDeps = SendDeps & {
  /** The tests' deadline for one look at the app's database; the apps' call limit by default. */
  appDataDeadlineMs?: number
}

type OfCompany = { person: Person; companyId: CompanyId; signal: AbortSignal }
type OfProject = Omit<OfCompany, 'signal'> & { projectId: ProjectId }

function appReadSignal(deps: AppDataDeps, signal: AbortSignal) {
  return AbortSignal.any([
    signal,
    AbortSignal.timeout(deps.appDataDeadlineMs ?? APP_CALL_LIMITS.callDeadlineMs),
  ])
}

const UNAVAILABLE = { kind: 'UNAVAILABLE' } as const

async function appTableCount(
  deps: AppDataDeps,
  input: AppReadInput,
): Promise<CompanyAppTables['tables'] | null> {
  const found = await appTablesOf(deps, input)
  switch (found.kind) {
    case 'NO_APP':
      return null
    case 'FAILED':
      return UNAVAILABLE
    case 'TABLES':
      return { kind: 'COUNTED', count: found.tables.length }
    default:
      return found satisfies never
  }
}

async function companyTables(
  deps: AppDataDeps,
  input: OfCompany,
): Promise<{ apps: CompanyAppTables[] }> {
  const { companyId, person } = input
  const scope = { companyId, personId: person.id }
  const names = await deps.identity.readAs(scope, 'viewAppData', async (tx, proof) => {
    const ready = await tx
      .select({ id: app.projectId })
      .from(app)
      .where(and(eq(app.companyId, companyId), eq(app.databaseReady, true)))
    const ids = ready.map(({ id }) => ProjectId.parse(id))
    return deps.projects.reachedProjectNamesOf(tx, { companyId, ids }, { kind: 'PERSON', proof })
  })
  if (names.size === 0) return { apps: [] }

  const signal = appReadSignal(deps, input.signal)
  const expired = Promise.withResolvers<CompanyAppTables['tables']>()
  function expire() {
    expired.resolve(UNAVAILABLE)
  }
  if (signal.aborted) expire()
  else signal.addEventListener('abort', expire, { once: true })
  try {
    // The shared budget also bounds lookup and login repair, which do not take a signal.
    const apps = await Promise.all(
      [...names]
        .sort(([, a], [, b]) => a.localeCompare(b))
        .map(async ([id, name]) => {
          const tables = signal.aborted
            ? UNAVAILABLE
            : await Promise.race([
                appTableCount(deps, { scope, projectId: id, signal }),
                expired.promise,
              ])
          return tables === null ? [] : [{ project: { id, name }, tables }]
        }),
    )
    return { apps: apps.flat() }
  } finally {
    signal.removeEventListener('abort', expire)
  }
}

/** The app's tables, each with its rows counted in one read. */
async function summariesOf(deps: AppDataDeps, read: AppReadInput, app: readonly AppTable[]) {
  const counts = await rowCountsOf(deps, { ...read, tables: app })
  return app.map(
    ({ name }, at): AppTableSummary => ({ name, rows: counts[at] ?? { kind: 'UNKNOWN' } }),
  )
}

/**
 * A Projeto's app tables and rows, for who builds (capacity 1): the Hub admits the person and the
 * live Projeto in a read-only transaction first, and only then asks the app's database. A table that
 * is not in the catalog, or a Projeto with no app, is not found; the database silent is the failure
 * the screen retries, and a page past the cap is too wide to show.
 */
export function createAppData(deps: AppDataDeps) {
  async function admit(input: OfProject & { signal: AbortSignal }) {
    const { person, companyId, projectId } = input
    await deps.identity.readAs({ companyId, personId: person.id }, 'viewAppData', (tx, proof) =>
      liveProject(deps, tx, input, proof),
    )
    return {
      scope: { companyId, personId: person.id },
      projectId,
      signal: appReadSignal(deps, input.signal),
    }
  }
  return Object.freeze({
    companyTables: (input: OfCompany) => companyTables(deps, input),
    tables: async (input: OfProject & { signal: AbortSignal }): Promise<AppTables> => {
      const read = await admit(input)
      const found = await appTablesOf(deps, read)
      switch (found.kind) {
        case 'NO_APP':
          return { kind: 'NO_APP' }
        case 'FAILED':
          throw new Failure('APP_DATABASE_UNAVAILABLE', { details: { answer: found.code } })
        case 'TABLES':
          return { kind: 'TABLES', tables: await summariesOf(deps, read, found.tables) }
        default:
          return found satisfies never
      }
    },
    rows: async (
      input: OfProject & {
        signal: AbortSignal
        table: AppTableName
        page: string | undefined
      },
    ): Promise<AppRows> => {
      const read = await admit(input)
      const rows = await appRowsOf(deps, {
        ...read,
        name: input.table,
        page: input.page,
      })
      switch (rows.kind) {
        case 'NONE':
          throw new Failure('NOT_FOUND', { details: { reason: 'NO_TABLE' } })
        case 'FAILED':
          throw new Failure(
            rows.code === 'APP_DATA_TOO_LARGE' ? 'APP_TABLE_TOO_WIDE' : 'APP_DATABASE_UNAVAILABLE',
            { details: { answer: rows.code } },
          )
        case 'ROWS':
          return { columns: rows.columns, rows: rows.rows, next: rows.next }
        default:
          return rows satisfies never
      }
    },
  })
}
export type AppData = ReturnType<typeof createAppData>
