import { join } from 'node:path'
import { getStatus } from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import { builderOf } from './builder-of.ts'
import { centralOf } from './central-of.ts'
import type { CloudflareBridges } from './platform/cloudflare-bridges.ts'
import { createCloudflareBridges } from './platform/cloudflare-bridges.ts'
import { runFirstPerson, runMigrate } from './commands.ts'
import { conversationsOf, ownedConversationsOf } from './conversations-of.ts'
import { dataLakeOf } from './data-lake-of.ts'
import { createModelAccounts, signInFlows } from './harness/model-accounts/public.ts'
import { createNetwork } from './harness/network/public.ts'
import { accessOf } from './hub/access/public.ts'
import type { Apps, Ungranted } from './hub/apps/public.ts'
import {
  appAccessOf,
  appsPublishedBy,
  createAppRemoval,
  createApps,
  versionNumbersOf,
} from './hub/apps/public.ts'
import { createAudit } from './hub/audit/public.ts'
import type { Connectors, ConnectorTuning } from './hub/connectors/public.ts'
import { createConnectors } from './hub/connectors/public.ts'
import { companyScope, discoveryStates, lakeCopiesOf, markedTablesOf } from './hub/copies/public.ts'
import type { DataDeps } from './hub/data/public.ts'
import { createCompanyData, createDataReads, recordRead } from './hub/data/public.ts'
import type { Identity } from './hub/identity/public.ts'
import { createIdentity } from './hub/identity/public.ts'
import { notificationsOf } from './hub/notifications/public.ts'
import { createProjects } from './hub/projects/public.ts'
import type { StartClock } from './hub/runs/public.ts'
import { savedQueriesOf } from './hub/saved-queries/public.ts'
import type { Status } from './hub/status/public.ts'
import { createStatus } from './hub/status/public.ts'
import { createTreatment, lakeNamesOf, treatedNamesOf } from './hub/treatment/public.ts'
import type { BuilderDeps } from './mastra/index.ts'
import { mountStudio } from './mastra/index.ts'
import type { CopyQueue, CopyTasks, LakeReads, LakeStacks, LakeTables } from './platform/aws.ts'
import { createAws, subjectPortsOf } from './platform/aws.ts'
import type { CloudflareApps } from './platform/cloudflare.ts'
import { createCloudflareApps } from './platform/cloudflare.ts'
import type { CompanyPostgres } from './platform/company-postgres.ts'
import { createCompanyPostgres, neonTransport } from './platform/company-postgres.ts'
import type { Config } from './platform/config.ts'
import { readConfig } from './platform/config.ts'
import type { Database, MastraPool } from './platform/database.ts'
import {
  assertMigrated,
  assertRuntimeLogin,
  databaseFailure,
  openDatabase,
  openMastraPool,
} from './platform/database.ts'
import { createEdgeServer } from './platform/edge-server.ts'
import type { FailureLog } from './platform/failure.ts'
import { Failure, logFailure } from './platform/failure.ts'
import { registerHealth } from './platform/health.ts'
import { answer, createServer, serve } from './platform/http.ts'
import { bootLog, closeListeners, listenQuietly, shutDownOnSignal } from './platform/lifecycle.ts'
import type { SendMail } from './platform/mail.ts'
import { createMail } from './platform/mail.ts'
import { watchMemory } from './platform/memory.ts'
import { migrateExitCode } from './platform/migrate.ts'
import { loadMigrationRule } from './platform/migration-rule.ts'
import type { NeonProjects } from './platform/neon.ts'
import { createNeonProjects } from './platform/neon.ts'
import { runReseal } from './reseal.ts'

const WEB_ROOT = join(import.meta.dirname, '..', '..', 'web', 'dist')

// Within the 15 s shutdown deadline: each live provider token's logout gets this long.
const SHUTDOWN_LOGOUT_MS = 5_000
/** `webRoot` is where the built screens are; without them `/` answers 404. */
export async function createHub(
  config: Config,
  deps: Omit<Subjects, 'data' | 'access' | 'lakeRuns' | 'lakeClock' | 'ownedConversations'> & {
    status: Status
    identity: Identity
    webRoot?: string
  },
): Promise<FastifyInstance> {
  const app = await createServer(config, {
    webRoot: deps.webRoot ?? WEB_ROOT,
    readSession: deps.identity.readSession,
    routes: (api) => hubRoutes(api, deps),
  })
  if (config.studio) {
    const { company } = config.studio
    await mountStudio(app, { mastra: deps.conversations.mastra, auth: deps.identity.auth, company })
  }
  await app.ready()
  return app
}

function hubRoutes(app: FastifyInstance, deps: Parameters<typeof createHub>[1]): void {
  registerHealth(app)
  serve(app, getStatus, async () => answer(await deps.status.read()))
  deps.identity.routes(app, {
    releaseConversations: deps.releaseConversations,
    apps: { ...deps.projects.appInvitations, publishedBy: appsPublishedBy },
  })
  for (const part of [
    ...[deps.operations, deps.projects, deps.apps, deps.modelAccounts, deps.notifications],
    ...[deps.connectors, deps.audit, deps.dataGrants],
    ...[deps.dataReads, deps.lakes, deps.lakeCopies, deps.network, deps.treatment],
    deps.savedQueries,
  ]) {
    part.routes(app)
  }
}

type Subjects = ReturnType<typeof subjectsOf>

/** The listener on `HUB_EDGE_PORT`: the apps' dispatcher's calls and nothing else (security S48). */
export async function createEdgeHub(
  config: Config,
  deps: { apps: Apps; connectors: Connectors },
): Promise<FastifyInstance> {
  const edge = await createEdgeServer(config)
  deps.apps.edgeRoutes(edge)
  deps.connectors.edgeRoutes(edge)
  await edge.ready()
  return edge
}

type SubjectDeps = {
  database: Database
  config: Config
  identity: Identity
  sendMail: SendMail
  neon: NeonProjects
  /** The companies' lakes in AWS (card o-lago-da-empresa-nasce-e-some). */
  lakeStacks: LakeStacks
  /** The copy's tasks, its end queue and the lake's tables in AWS (step "A primeira cópia chega ao lago"). */
  copyTasks: CopyTasks
  /** The database bridges' adapter; absent, the configuration's (a test hands its double). */
  bridges?: CloudflareBridges | null | undefined
  copyQueue: CopyQueue
  lakeTables: LakeTables
  /** The lake's reads as the asker, through its reader role (card #1647). */
  lakeReads: LakeReads
  /** A test's clock for a disconnection's wait on its copy task's stop (`test-lake-copy.ts`). */
  copyStopWait?: StartClock
  /** A test's clock for the pace of the start's pass over the left parameters (`test-lake-copy.ts`). */
  copyStartPace?: StartClock
  companyPostgres: CompanyPostgres
  cloudflare: CloudflareApps
  mastraPool: MastraPool
  log: FailureLog
  tuning?: ConnectorTuning
  /** The tests' budget for a send's prune (`test-hub.ts`); production's by default. */
  pruneBudgetMs?: number
  /** The tests' deadline for one look at an app's database (`test-hub.ts`); the apps' call limit by default. */
  appDataDeadlineMs?: number
  /** The tests' machines and models for the Builder (`mastra/conversations-close.test.ts`). */
  builder?: Partial<BuilderDeps>
}

/**
 * The subjects past identity, each reaching another only through its ports (code C4), and Neon,
 * the companies' databases and Cloudflare only through the ports it is given (C56). Deleting a
 * Projeto or a client reaches its apps through the apps' removal, made before either subject. The
 * Builder's model accounts reach identity the same way, with the installation's seal keys, and its
 * conversations reach Mastra's database only through the pool of Mastra's own login (0010).
 */
export function subjectsOf(deps: SubjectDeps) {
  const { database, config, log, neon } = deps
  const identity = deps.identity.ports
  const { appsDomain, sealKeys } = config
  const appRemoval = createAppRemoval(deps)
  const network = createNetwork({ database, identity, log })
  const notifications = notificationsOf({
    ...{ ...deps, identity, publicOrigin: config.publicOrigin },
    noticed: (...args) => treatment.noticed(...args),
  })
  const conversations = conversationsOf({
    ...{ log, mastraPool: deps.mastraPool, automationClock: config.automationClock },
    ...{ lakeRuns: () => lakeRuns, lakeClock: () => lakeClock },
    builder: builderOf({ ...deps, identity }),
  })
  const { owned, releaseConversations } = ownedConversationsOf({
    ...{ database, identity, conversations },
  })
  const projects = createProjects({
    ...{ database, identity, neon, log, appsDomain, appRemoval, appVersionsOf: versionNumbersOf },
    ...{ releaseConversations, ...appAccessOf(database), publicOrigin: config.publicOrigin },
  })
  const bridges =
    deps.bridges === undefined ? createCloudflareBridges({ config, log }) : deps.bridges
  const { lakes, operations } = centralOf({
    ...{ bridges },
    ...{ database, identity, config, log, aws: deps.lakeStacks, projects: projects.ports },
    ...{ appRemoval, releaseConversations, tables: deps.lakeTables },
    eraseCopies: (company) => lakeCopies.erase(company),
  })
  // The connectors come below, after the apps whose door they read; a publish comes long after.
  const ungranted: Ungranted = (...args) => connectors.ungranted(...args)
  const checks = { ungranted, lakeTablesOf: markedTablesOf }
  const apps = createApps({
    ...{ ...deps, ...checks, identity, appsDomain, recordRead: recordRead(deps) },
    ...{ appDataDeadlineMs: deps.appDataDeadlineMs, projects: projects.ports },
  })
  const modelAccounts = createModelAccounts({
    ...{ database, identity, sealKeys, flows: signInFlows(), log },
  })
  const connectors = createConnectors({
    ...{ ...deps, identity, door: apps.connectorCall, recordRead: recordRead(deps) },
    leaveCopy: (at, tx) => lakeCopies.leave(at, tx),
    drainCopy: (at, door) => lakeCopies.drain(at, door),
    markedTablesOf,
    bridges,
    discovery: {
      start: ({ companyId, connectionId }) =>
        lakeRuns.iniciarDescoberta(companyScope(companyId), connectionId),
      states: discoveryStates,
    },
  })
  const lake = { ...deps, identity, source: connectors.copies, apps }
  // The treatment comes below, over the copies' queue; a copy ends long after.
  const { lakeRuns, lakeCopies, lakeClock } = lakeCopiesOf({
    ...lake,
    treatment: () => treatment.hooks,
    treatedNames: (tx, companyId) => treatedNamesOf(connectors.copies, tx, companyId),
  })
  const treatment = createTreatment({
    ...{ database, identity, log, source: connectors.copies, tasks: deps.copyTasks },
    tables: deps.lakeTables,
    ...{
      treatable: config.aws.treatable,
      watch: () => lakeRuns.watch,
      notify: notifications.notify,
    },
  })
  const { access, dataGrants } = accessOf({
    ...deps,
    sources: { ...connectors.access, lakeNames: lakeNamesOf },
  })
  const { data, dataReads } = dataOf({
    ...{ database, identity, log, access, projects: projects.ports },
    connectors: () => connectors,
    lake: dataLakeOf({ config, reads: deps.lakeReads, source: connectors.copies, treatment }),
  })
  const audit = createAudit({ database, identity })
  const savedQueries = savedQueriesOf({ database, identity })
  return {
    ...{ projects, operations, lakes, apps, modelAccounts, access, dataReads },
    ...{ conversations, notifications, connectors, data, audit, dataGrants },
    ...{ ownedConversations: owned, releaseConversations },
    ...{ lakeRuns, lakeClock, lakeCopies, network, treatment, savedQueries },
  }
}

/** The access contract the agents read through, and the Registro de dados its reads leave. */
function dataOf(deps: DataDeps) {
  return { data: createCompanyData(deps), dataReads: createDataReads(deps) }
}

async function runServer(): Promise<void> {
  const config = readConfig('serve')
  const log = bootLog(config.logLevel)
  const database = openDatabase({ url: config.databaseUrl, log })
  const mastraPool = openMastraPool({ url: config.mastraDatabaseUrl, log })
  try {
    await assertRuntimeLogin(database)
    await assertMigrated(database)
    await loadMigrationRule()
    const status = createStatus({ version: config.version, database })
    // One mail adapter for the identity's invitations and the notifications' e-mail (step 24.2).
    const sendMail = createMail({ config, log })
    const identity = createIdentity({ database, config, log, sendMail })
    const neon = createNeonProjects({ config, log })
    const aws = createAws({ config, log })
    const companyPostgres = createCompanyPostgres({
      transport: neonTransport,
      appLoginKey: config.appLoginKey,
    })
    const cloudflare = createCloudflareApps({ config, log })
    const subjects = subjectsOf({
      ...{ database, config, identity, sendMail },
      ...{ neon, companyPostgres, cloudflare, mastraPool, log },
      ...subjectPortsOf(aws),
    })
    const { projects, apps, conversations, modelAccounts, connectors } = subjects
    await conversations.prepare()
    const app = await createHub(config, { status, identity, ...subjects })
    await conversations.start()
    const edge = await createEdgeHub(config, { apps, connectors })
    const grace = shutDownOnSignal(app, edge, {
      settle: (bound) => conversations.settle(bound),
      drain: () => conversations.close(),
      // Every live provider token is logged out before the database closes.
      release: () =>
        connectors
          .closeAll(SHUTDOWN_LOGOUT_MS)
          .finally(() => Promise.all([database.close(), mastraPool.end()]).then(() => undefined)),
    })
    try {
      await listenQuietly(edge, config.edgePort)
      await listenQuietly(app, config.port)
      app.log.info('LISTENING')
      watchMemory(log)
      await status.recordStart()
      // The passes at start run after the Hub answers: a Cloudflare or Neon out never keeps it down.
      void apps.repair().catch((error: unknown) => logFailure(log, databaseFailure(error)))
      void subjects.treatment.sweepAll()
      void projects
        .nameDatabases()
        .catch((error: unknown) => logFailure(log, databaseFailure(error)))
      void modelAccounts
        .readUnserved()
        .catch((error: unknown) => logFailure(log, databaseFailure(error)))
    } catch (error) {
      grace.uninstall()
      await closeListeners([app, edge], () => conversations.close())
      throw error
    }
  } catch (error) {
    await Promise.all([database.close(), mastraPool.end()])
    throw error
  }
}

const COMMANDS: Record<string, (args: string[]) => Promise<void>> = {
  migrate: runMigrate,
  reseal: runReseal,
  'first-person': runFirstPerson,
}

async function run(): Promise<void> {
  try {
    const [command = '', ...args] = process.argv.slice(2)
    await (COMMANDS[command] ?? runServer)(args)
  } catch (error) {
    const failure =
      error instanceof Failure ? error : new Failure('INTERNAL_UNEXPECTED', { cause: error })
    logFailure(bootLog('info'), failure)
    process.exitCode = migrateExitCode(failure)
  }
}

if (import.meta.main) await run()
