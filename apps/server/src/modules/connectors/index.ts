import type { Connector, ConnectorId } from '@conexus/connectors'
import { CONNECTORS, DATABASES } from '@conexus/connectors'
import type { ConnectionId } from '@conexus/contracts'
import { CALL_DEADLINE_MS, CompanyId } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import type { CloudflareBridges } from '../../infra/cloudflare/cloudflare-bridges.ts'
import type { Config } from '../../infra/config/config.ts'
import type { ConnectorApp } from '../../infra/config/connectors.ts'
import type { SealKeys } from '../../infra/crypto/seal.ts'
import type { Database } from '../../infra/database/database.ts'
import type { FailureLog } from '../../infra/failure.ts'
import { Failure } from '../../infra/failure.ts'
import type { IdentityPorts } from '../../platform/identity/index.ts'
import { accessEffect, accessOperations, accessSystems } from './access-source.ts'
import type { AppDoorPort } from './app-calls.ts'
import { createAppCalls } from './app-calls.ts'
import { isOAuth } from './apps.ts'
import type { MarkedTablesOf } from './apps-reading.ts'
import { appsReadingOf } from './apps-reading.ts'
import { createAssistantConnectors } from './assistant-port.ts'
import { createCopySource } from './copy-source.ts'
import type { Lookup4 } from './database-address.ts'
import { lookup4 } from './database-address.ts'
import { createExecutor } from './executor.ts'
import type { OfGrant } from './grants.ts'
import { grant } from './grants.ts'
import { createLimits } from './limits.ts'
import { ungrantedBy } from './publish-check.ts'
import { reseal } from './reseal.ts'
import { registerAppCallRoutes, registerConnectionRoutes } from './routes.ts'
import type { Deps } from './rows.ts'
import { connectorIn } from './rows.ts'

export type { Connector } from '@conexus/connectors'
export {
  AccountRef,
  CONNECTORS,
  DATABASE_DIALECTS,
  portugueseOf,
  treatedColumnType,
} from '@conexus/connectors'
export { connectorEntryOf, subjectsOf } from './catalog-subjects.ts'
export type { CopyColumn, CopyRefused, DictionaryRead } from './copy-columns.ts'
export type {
  CopyConnection,
  CopySource,
  MoldTest,
} from './copy-source.ts'
export type { DatabaseOpened } from './copy-source-database.ts'
export type { CopyTable } from './copy-table.ts'
export { databaseTableOf } from './copy-table.ts'
export { bridgesOutside } from './database-connectivity.ts'
export type { Discovered } from './discovered.ts'
export { saveDiscovery } from './discovered.ts'
export type { Fall } from './key-state.ts'
export { noticedConnections } from './noticed.ts'
export { CONNECTOR_CALLS_PER_TURN } from './offered.ts'
export { operationLabel } from './operation-facts.ts'
export { isRemoving, refuseRemoving } from './removing.ts'
export { TurnKey } from './scope.ts'
export type { WriteRequest } from './write.ts'

/**
 * What tests change: a shorter deadline, the clock a write and a cursor are dated by (production's
 * is the machine's), and the catalog, with a connector of the test's own beside the kit's.
 */
export type ConnectorTuning = {
  callDeadlineMs?: number
  now?: (() => Date) | undefined
  catalog?: readonly Connector[] | undefined
  lookup4?: Lookup4 | undefined
  turnsKept?: number | undefined
}

export type Connectors = ReturnType<typeof createConnectors>

/**
 * The company's connections to outside systems (decision 0056): the only subject that imports the
 * kit and opens a connection's seal. A double's origin the configuration names for a connector the
 * kit does not have refuses the Hub (criterion 16), and so does an app's keys for a connector the
 * kit does not have or that is not OAuth (19.1, criterion 10). Tests shorten the deadline.
 */
export function createConnectors(deps: {
  database: Database
  identity: IdentityPorts
  config: Pick<Config, 'sealKeys' | 'connectorOrigins' | 'connectorApps' | 'publicOrigin'>
  log: FailureLog
  /** The apps' door: who an app's call is, the version its session gets and its manifest. */
  door: AppDoorPort
  /** The Registro's one writer, which every live read leaves its line through. */
  recordRead: Deps['recordRead']
  leaveCopy: Deps['leaveCopy']
  emptyCopy: Deps['emptyCopy']
  accounts: Deps['accounts']
  copiedColumns: Deps['copiedColumns']
  bridges: CloudflareBridges | null
  discovery: Deps['discovery']
  /** The bell's notice that a connection stopped working. */
  connectionRefused: Deps['connectionRefused']
  /** The lake's marked tables, for who reads them through an app. */
  markedTablesOf: MarkedTablesOf
  tuning?: ConnectorTuning
}) {
  const catalog = deps.tuning?.catalog ?? CONNECTORS
  const now = deps.tuning?.now ?? (() => new Date())
  const origins = new Map<ConnectorId, string>()
  for (const [id, origin] of deps.config.connectorOrigins ?? []) {
    const connector = connectorIn({ catalog }, id)
    if (connector === undefined)
      throw new Failure('CONFIG_INVALID', {
        details: { variables: 'HUB_CONNECTOR_ORIGINS', reason: 'unknown connector' },
      })
    origins.set(connector.id, origin)
  }
  const apps = new Map<ConnectorId, ConnectorApp>()
  for (const [id, app] of deps.config.connectorApps ?? []) {
    const connector = connectorIn({ catalog }, id)
    if (connector === undefined || !isOAuth(connector))
      throw new Failure('CONFIG_INVALID', {
        details: { variables: 'HUB_CONNECTOR_APPS_FILE', reason: 'not an OAuth connector' },
      })
    apps.set(connector.id, app)
  }
  const executor = createExecutor({
    fetch,
    origins,
    log: deps.log,
    now,
  })
  const limits = createLimits({ executor, log: deps.log, now })
  const routeDeps = {
    ...deps,
    sealKeys: deps.config.sealKeys,
    publicOrigin: deps.config.publicOrigin,
    apps,
    origins,
    executor,
    limits,
    log: deps.log,
    callDeadlineMs: deps.tuning?.callDeadlineMs ?? CALL_DEADLINE_MS,
    catalog,
    databases: DATABASES,
    lookup4: deps.tuning?.lookup4 ?? lookup4,
    now,
    discovery: startsCopy(deps.discovery, (at) => copies.refresh(at)),
  }
  const copies = createCopySource(routeDeps)
  const appCalls = createAppCalls(routeDeps, deps.door)
  const assistant = createAssistantConnectors(routeDeps, deps.tuning?.turnsKept)
  return Object.freeze({
    routes: (app: FastifyInstance) => registerConnectionRoutes(app, routeDeps),
    edgeRoutes: (edge: FastifyInstance) => registerAppCallRoutes(edge, appCalls),
    /** What Publicar asks: what the Projeto may not read, then what the role of who publishes lacks (decision C1). */
    ungranted: ungrantedBy(deps.identity),
    /** What the Assistant's tools and conversation scope read: the chosen connections of its place, read only (step 24.1, U1). */
    assistant,
    /** What the Assistant's hand-off releases to the Projeto it made (step 24.3.2), as the grant route does. */
    grants: {
      grant: (input: OfGrant) => grant(routeDeps, input),
    },
    /** The lake copy's reach of a connection: its opened fields for a round, and the dictionary's columns. */
    copies,
    /** The connections a place offers, for the access door. */
    access: Object.freeze({
      systems: accessSystems(routeDeps),
      effectOf: accessEffect(routeDeps),
      operationsOf: accessOperations(routeDeps),
      appsReading: appsReadingOf(deps.markedTablesOf),
    }),
    /** The Hub's end: every live token logged out before the database closes. */
    closeAll: limits.closeAll,
  })
}

/** With no copy to run, nothing else reads the tables the person is about to pick. */
function startsCopy(
  rounds: Deps['discovery'],
  read: (at: Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>) => void,
): Deps['discovery'] {
  return {
    ...rounds,
    async copy(at) {
      const started = await rounds.copy(at)
      if (started.kind === 'NO_COPY') read(at)
      return started
    },
  }
}

/** The companies with a connection, read by the Hub's own login: the lake copies' clock looks at no other. */
export async function companiesWithConnections(database: Database): Promise<CompanyId[]> {
  const found = await database.installationRead((tx) =>
    tx.execute(sql`select company_id from connectors.companies_with_seals()`),
  )
  return found.rows.map((row) => CompanyId.parse(Object(row).company_id))
}

/** The `reseal` command's work for the connections: every one on the key that seals. */
export function resealConnections(deps: { database: Database; sealKeys: SealKeys }) {
  return reseal(deps)
}
