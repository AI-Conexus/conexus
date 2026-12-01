import type { AgentId, ConversationId } from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import type { Database } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import type { AppDataDeps } from './app-data.ts'
import { createAppData } from './app-data.ts'
import { recordedAppRead } from './app-data-record.ts'
import { appDatabaseOf, readAppData } from './app-database.ts'
import { endAppSessions } from './app-sessions.ts'
import { appTablesOf } from './app-tables.ts'
import { createAppVersions } from './app-versions.ts'
import { createBuilderData } from './builder-data.ts'
import { endConference, openConference } from './conference.ts'
import { presentUnlessReadsAll, reachesAppData } from './data-reach.ts'
import type { AppDeps } from './handoff.ts'
import { createAppDoor } from './handoff.ts'
import type { PublishDeps } from './live.ts'
import { publicationsOf } from './publications.ts'
import type { RemovalDeps } from './removal.ts'
import {
  claimForDeletion,
  deleteCompanyBlobs,
  removeCompanyWorkers,
  removeProjectApp,
} from './removal.ts'
import type { RepairDeps } from './repair.ts'
import { repairApps } from './repair.ts'
import {
  registerDataRoutes,
  registerEdgeRoutes,
  registerHandoffRoute,
  registerVersionRoutes,
} from './routes.ts'
import type { SendDeps } from './send.ts'
import { publishedRolesOf } from './versions.ts'

/** What a Projeto's page reads of its app: the Prévia's and the published version (step 17). */
export { appsPublishedBy } from './live.ts'
export { versionNumbersOf } from './versions.ts'

export type Apps = ReturnType<typeof createApps>
export type { LakeTablesOf } from './data-check.ts'
export { tablesReadBy } from './data-check.ts'
/** What the Prévia's version and the published one read of the lake, together. */
export { dataSetOf } from './data-set.ts'
export type { ConnectorCall } from './handoff.ts'
export type { CloseRequests, PublishDeps, PublishInput, Ungranted } from './live.ts'
/**
 * What a request to publish reaches the apps through (step 24.3.4): the app's lock, the kept version
 * it names, and the publish a decision makes.
 */
export { publishIn } from './live.ts'
export type { Publications, PublicationsOf } from './publications.ts'
export { keptVersionOf, lockApp, publishedAppsOf } from './versions.ts'

/**
 * What Projects asks of the apps for who uses them: the published version's roles, and the end of a
 * person's sessions once their access is taken, after the commit (step 18, D and S13).
 */
export function appAccessOf(database: Database) {
  return Object.freeze({
    publishedRolesOf,
    endAppSessions: (ids: Parameters<typeof endAppSessions>[1]) =>
      endAppSessions({ database }, ids),
  })
}

/**
 * How deleting a Projeto, or a client, removes its apps: Workers, schemas and logins before rows
 * (code C8). It needs no other subject, so `main.ts` makes it first and hands it to both.
 */
export function createAppRemoval(deps: RemovalDeps) {
  return Object.freeze({
    claimForDeletion,
    removeProjectApp: (input: Parameters<typeof removeProjectApp>[1]) =>
      removeProjectApp(deps, input),
    removeCompanyWorkers: (input: Parameters<typeof removeCompanyWorkers>[1]) =>
      removeCompanyWorkers(deps, input),
    deleteCompanyBlobs,
  })
}

/**
 * The app of a Projeto: the pass the Hub gives a person, what the apps' dispatcher asks on each
 * call (decision 0041), and the versions every member's Builder turn sends (decision 0043, step
 * 14.1), which every member lists and an owner, an administrator or a developer publishes. It
 * reaches identity and Projects only through their ports (code C4), Neon and Cloudflare only
 * through the ports `main.ts` hands it (C56).
 */
export function createApps(
  deps: AppDeps &
    RepairDeps &
    Omit<PublishDeps, 'log'> &
    Pick<AppDataDeps, 'appDataDeadlineMs'> &
    Pick<SendDeps, 'recordRead'>,
) {
  const door = createAppDoor(deps)
  const versions = createAppVersions(deps)
  const data = createAppData(deps)
  return Object.freeze({
    routes: (app: FastifyInstance) => {
      registerHandoffRoute(app, door)
      registerVersionRoutes(app, versions)
      registerDataRoutes(app, data)
    },
    edgeRoutes: (edge: FastifyInstance) => registerEdgeRoutes(edge, door, deps.recordRead),
    /** What the connectors' door asks of an app call: who, the version the session gets and its manifest (step 20). */
    connectorCall: door.connectorCall,
    /** One pass over the companies' apps at start (architecture §8). */
    repair: () => repairApps(deps),
    /** The app's catalog a publish by a decision compares with, read before its transaction. */
    presentUnlessReadsAll: (input: Parameters<typeof presentUnlessReadsAll>[1]) =>
      presentUnlessReadsAll(deps, input),
    /** Where a Builder turn's version goes to the Projeto's app (step 14.1). */
    sendFromBuilder: versions.sendFromBuilder,
    /** Where a Builder turn's version opens for its browser, and its session ends. */
    confer: Object.freeze({
      open: (input: Parameters<typeof openConference>[1]) => openConference(deps, input),
      end: (input: Parameters<typeof endConference>[1]) => endConference(deps, input),
    }),
    /** What a Projeto's agents read of its app's data, and whether it has an app to read (step 24.3, U3). */
    readAppData: async (
      input: Parameters<typeof readAppData>[1] & {
        thread: ConversationId | null
        agentId?: AgentId
      },
    ) => {
      const { scope, projectId, statement, thread, agentId } = input
      const who = { by: 'agent', ...scope, projectId, thread, agentId } as const
      if ((await reachesAppData(deps, { ...scope, projectId })) !== 'REACHED') {
        throw new Failure('NOT_FOUND')
      }
      return recordedAppRead(deps.recordRead, who, statement, () => readAppData(deps, input))
    },
    /** What the Builder reads and checks of a Projeto's app data, admitted by `useConversations` on each call (Capacidade 3). */
    builderData: createBuilderData(deps),
    /** The app's tables with their columns, one list for the Dados page and the Construtor. */
    appTables: (input: Parameters<typeof appTablesOf>[1]) => appTablesOf(deps, input),
    /** What a round of the lake publishes to the company's apps (lake 4, U4). */
    publications: (at: Parameters<typeof publicationsOf>[1], tables: readonly string[]) =>
      publicationsOf(deps, at, tables),
    hasAppData: async (input: Parameters<typeof appDatabaseOf>[1]) =>
      (await appDatabaseOf(deps, input)) !== undefined,
  })
}
