import { join } from 'node:path'
import { APP_CALL_LIMITS, APP_COMPATIBILITY_DATE, ASSETS_FOLDER } from '@conexus/app-contract'
import { getStatus } from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import { centralOf } from './central-of.ts'
import { runFirstPerson, runMigrate } from './commands.ts'
import { conversationsOf } from './conversations-of.ts'
import { createModelAccounts, signInFlows } from './harness/model-accounts/public.ts'
import { createNetwork } from './harness/network/public.ts'
import { createAccess } from './hub/access/public.ts'
import type { Apps, CloseRequests, Ungranted } from './hub/apps/public.ts'
import { appAccessOf, createAppRemoval, createApps, versionNumbersOf } from './hub/apps/public.ts'
import type { Connectors, ConnectorTuning } from './hub/connectors/public.ts'
import { createConnectors, roleKit } from './hub/connectors/public.ts'
import type { ConversationReleaseScope } from './hub/conversations/public.ts'
import { createConversations } from './hub/conversations/public.ts'
import type { StartClock } from './hub/copies/public.ts'
import { lakeCopiesOf } from './hub/copies/public.ts'
import type { DataDeps } from './hub/data/public.ts'
import { createCompanyData, createDataReads, recordRead } from './hub/data/public.ts'
import type { Identity } from './hub/identity/public.ts'
import { createIdentity } from './hub/identity/public.ts'
import { notificationsOf } from './hub/notifications/public.ts'
import { createProjects } from './hub/projects/public.ts'
import { requestsOf } from './hub/requests/public.ts'
import type { Status } from './hub/status/public.ts'
import { createStatus } from './hub/status/public.ts'
import { createTreatment } from './hub/treatment/public.ts'
import type { BuilderDeps } from './mastra/index.ts'
import { conversationThreads, e2bMachines, hubModels, mountStudio } from './mastra/index.ts'
import type { CopyQueue, CopyTasks, LakeStacks, LakeTables } from './platform/aws.ts'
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
    apps: deps.projects.appInvitations,
  })
  for (const part of [
    ...[deps.operations, deps.projects, deps.apps, deps.modelAccounts, deps.notifications],
    ...[deps.connectors],
    ...[deps.requests, deps.dataReads, deps.lakes, deps.lakeCopies, deps.network, deps.treatment],
  ]) {
    part.routes(app)
  }
}

type Subjects = ReturnType<typeof subjectsOf>

const SERVES_ASSETS_ONLY = 'export default { fetch: () => new Response(null, { status: 404 }) }'

/**
 * The Builder's `publish`: the built files go to the apps' namespace as the Worker `teste-<app>`,
 * which serves them from its static assets, and the link is the test door's host for that app.
 */
function testAppSender(cloudflare: CloudflareApps, appsDomain: string): BuilderDeps['sendTestApp'] {
  return async (app, files) => {
    const main = {
      path: 'index.js',
      bytes: new TextEncoder().encode(SERVES_ASSETS_ONLY),
      mediaType: 'text/javascript',
    }
    const sent = await cloudflare.upload({
      worker: app.worker,
      mainModule: main.path,
      compatibilityDate: APP_COMPATIBILITY_DATE[1],
      files: [main, ...files.map((file) => ({ ...file, path: `${ASSETS_FOLDER}/${file.path}` }))],
      tags: ['teste'],
      cpuMs: APP_CALL_LIMITS.cpuMs,
    })
    if (sent.kind !== 'DONE' || sent.value !== 'UPLOADED') {
      throw new Error(
        `Cloudflare did not take the app (${sent.kind === 'DONE' ? sent.value : sent.kind}).`,
      )
    }
    return `https://${app.label}.${appsDomain}/`
  }
}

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
  copyQueue: CopyQueue
  lakeTables: LakeTables
  /** A test's clock for a disconnection's wait on its copy task's stop (`test-lake-copy.ts`). */
  copyStopWait?: StartClock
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
  const notifications = notificationsOf({ ...deps, identity, publicOrigin: config.publicOrigin })
  const { conversations, lakeClock } = conversationsOf({
    ...{ log, mastraPool: deps.mastraPool, automationClock: config.automationClock },
    lakeRuns: () => lakeRuns,
    builder: {
      machine: e2bMachines({
        apiKey: config.e2bApiKey.reveal(),
        template: config.machineTemplate,
        sandboxPrefix: `conexus-${config.installationId}`,
      }),
      models: hubModels({ database, identity, sealKeys, log }),
      sendTestApp: testAppSender(deps.cloudflare, appsDomain),
      ...deps.builder,
    },
  })
  const owned = createConversations({
    ...{ database, identity, threads: conversationThreads(conversations.mastra) },
  })
  async function releaseConversations(scope: ConversationReleaseScope) {
    await owned.release(scope)
    await conversations.release(scope)
  }
  const projects = createProjects({
    ...{ database, identity, neon, log, appsDomain, appRemoval, appVersionsOf: versionNumbersOf },
    ...{ releaseConversations, ...appAccessOf(database), publicOrigin: config.publicOrigin },
    // The requests come below, after the apps they publish through; a Projeto's read comes long after.
    publishRequestOf: (tx, input) => requests.publishRequestOf(tx, input),
  })
  const { lakes, operations } = centralOf({
    ...{ database, identity, config, log, aws: deps.lakeStacks, projects: projects.ports },
    ...{ appRemoval, releaseConversations, tables: deps.lakeTables },
    eraseCopies: (company) => lakeCopies.erase(company),
  })
  // The connectors come below, after the apps whose door they read; a publish comes long after.
  const ungranted: Ungranted = (tx, ids, declared, by) =>
    connectors.ungranted(tx, ids, declared, by)
  const closeRequests: CloseRequests = (tx, input) => requests.closeRequests(tx, input)
  const apps = createApps({
    ...{ ...deps, identity, appsDomain, ungranted, closeRequests, recordRead: recordRead(deps) },
    ...{ appDataDeadlineMs: deps.appDataDeadlineMs, projects: projects.ports },
  })
  const { noticeRequests } = notifications
  const requests = requestsOf({ database, identity, ungranted, noticeRequests, log })
  const flows = signInFlows()
  const modelAccounts = createModelAccounts({
    ...{ database, identity, sealKeys, flows, log },
  })
  const connectors = createConnectors({
    ...{ ...deps, identity, door: apps.connectorCall, recordRead: recordRead(deps) },
    leaveCopy: (at) => lakeCopies.leave(at),
  })
  const lake = { ...deps, identity, source: connectors.copies, clock: lakeClock }
  // The treatment comes below, over the copies' queue; a copy ends long after.
  const { lakeRuns, lakeCopies } = lakeCopiesOf({ ...lake, treatment: () => treatment.hooks })
  const treatment = createTreatment({
    ...{ database, identity, log, source: connectors.copies, tasks: deps.copyTasks },
    ...{ copy: config.aws.copy, treatable: config.aws.treatable, watch: () => lakeRuns.watch },
  })
  const access = createAccess({ database, identity, sources: connectors.access })
  const { data, dataReads } = dataOf({
    ...{ database, identity, log, access, projects: projects.ports },
    connectors: () => connectors,
  })
  return {
    ...{ projects, operations, lakes, apps, modelAccounts, requests, access, dataReads },
    ...{ conversations, notifications, connectors, data },
    ...{ ownedConversations: owned, releaseConversations },
    ...{ lakeRuns, lakeClock, lakeCopies, network, treatment },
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
    const identity = createIdentity({ database, config, log, sendMail, kit: roleKit() })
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
      settle: () => conversations.settle(),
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
