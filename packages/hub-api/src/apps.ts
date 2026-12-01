import { Caller } from '@conexus/app-contract'
import { z } from 'zod'
import { AppHost, HostLabel, PreviewHost } from './address.ts'
import { CompanyId } from './companies.ts'
import { QUERY_SQL_MAX } from './company-data.ts'
import { PersonId } from './identity.ts'
import { LIBRARY_ID, ProjectId } from './library-ids.ts'
import { defineOperation } from './operation.ts'

/** A one-use secret of the app's door, 32 random bytes in base64url: a pass, a binding, a session. */
const DoorSecret = z.string().regex(/^[A-Za-z0-9_-]{43}$/)

/** The header the dispatcher carries an app session in, from its `__Host-` cookie. */
export const APP_SESSION_HEADER = 'X-Conexus-App-Session'
/** The dispatcher's app session cookie: only its host, `Secure`, `Path=/`, never `Domain`. */
export const APP_SESSION_COOKIE = '__Host-conexus-app'
/** Where the dispatcher redeems a pass on the app's host. */
export const HANDOFF_PATH = '/__conexus/passagem'
/** How long a pass is good for, in seconds (security S22). */
export const HANDOFF_SECONDS = 60
/** Where the dispatcher sends a browser for a pass: the Hub's one `handoff` route (security S48). */
export const APP_OPEN_PATH = '/apps/open'

/** Who calls the app, as the app sees it in `props`: the contract's `Caller`, its ids branded. */
export const AppCaller = Caller.extend({ personId: PersonId, projectId: ProjectId })
export type AppCaller = z.infer<typeof AppCaller>

/** Any host of an app: the dispatcher's calls come from the published one or the Prévia's. */
const OnHost = z.object({ host: AppHost })

/**
 * The search of `APP_OPEN_PATH`: the published app's host, and the hash of its binding cookie's
 * secret. A tab gets the published app; the Prévia's host never comes here.
 */
export const AppOpenQuery = z.object({ host: HostLabel, binding: DoorSecret })

/** The Prévia's pass asks for its own host, and the hash of the frame's binding cookie's secret. */
const FrameHandoffBody = z.object({ host: PreviewHost, binding: DoorSecret })

/** The message the app's entry page sends the Hub's Prévia, from a frame with no app session. */
export const FRAME_ENTRY = 'conexus-entry'
export const FrameEntry = FrameHandoffBody.extend({ type: z.literal(FRAME_ENTRY) })
export type FrameEntry = z.infer<typeof FrameEntry>

export const createAppFrameHandoff = defineOperation({
  id: 'createAppFrameHandoff',
  summary:
    'Gives the Prévia a pass to the app on the host, for the browser whose binding hash it names.',
  method: 'POST',
  path: '/api/apps/frame-handoff',
  bodyLimit: 1024,
  input: { body: FrameHandoffBody },
  success: { status: 200, body: z.object({ location: z.url() }) },
  failures: ['NOT_FOUND', 'APP_DATA_NOT_REACHED', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const createAppSession = defineOperation({
  id: 'createAppSession',
  summary: 'Trades a pass, once, for a session of the app on the host and browser it was made for.',
  edge: true,
  method: 'POST',
  path: '/api/app-sessions',
  bodyLimit: 1024,
  input: { body: OnHost.extend({ code: DoorSecret, binding: DoorSecret }) },
  success: { status: 201, body: z.object({ session: DoorSecret }) },
  failures: ['APP_HANDOFF_INVALID', 'DATABASE_UNAVAILABLE'],
})

export const AppVersionId = z.string().regex(LIBRARY_ID).brand('AppVersionId')
export type AppVersionId = z.infer<typeof AppVersionId>

/**
 * A Worker in the namespace: a version's, named by its id (decision 0043), or a Projeto's
 * conference Worker, named by the Projeto.
 */
export const AppWorker = z.string().regex(/^[vc]-[A-Za-z0-9]{32}$/)
export type AppWorker = z.infer<typeof AppWorker>
export function appWorkerOf(versionId: AppVersionId) {
  return AppWorker.parse(`v-${versionId}`)
}
/** The Projeto's conference Worker: one per Projeto, replaced at each conference. */
export function appCheckWorkerOf(projectId: ProjectId) {
  return AppWorker.parse(`c-${projectId}`)
}

/**
 * Where the app's run login reaches the company's database; its `search_path` names the app's
 * schema, and the password is the dispatcher's to derive (decision 0043).
 */
export const AppDatabase = z.object({
  host: z.string().min(1),
  database: z.string().min(1),
  login: z.string().min(1),
})

/**
 * What the dispatcher needs for one call: who calls, and either the Worker of the version this
 * session gets (the Prévia's or the published one) with its database, or the example app of step 8
 * when a frame's Projeto has no version yet.
 */
export const AppCall = z.union([
  z.object({ caller: AppCaller, version: z.object({ worker: AppWorker }), database: AppDatabase }),
  z.object({
    caller: AppCaller,
    version: z.object({ example: z.literal(true) }),
    database: z.null(),
  }),
])
export type AppCall = z.infer<typeof AppCall>

export const checkAppCall = defineOperation({
  id: 'checkAppCall',
  summary:
    'Checks a call to an app against its session, the Hub session, the member and the Projeto.',
  edge: true,
  method: 'GET',
  path: '/api/app-sessions/current',
  bodyLimit: 1024,
  input: { query: OnHost },
  success: { status: 200, body: AppCall },
  failures: [
    'APP_SESSION_INVALID',
    'APP_ACCESS_REFUSED',
    'APP_NOT_FOUND',
    'APP_NOT_PUBLISHED',
    'DATABASE_UNAVAILABLE',
  ],
})

/** The session the dispatcher read from the app's cookie, parsed at the edge door. */
export const AppSessionToken = DoorSecret.brand('AppSessionToken')
export type AppSessionToken = z.infer<typeof AppSessionToken>

/**
 * What the dispatcher tells the Hub after an app's `db.query`, the query cut to its ceiling: the
 * person, the company and the Projeto come from the session, never from the body; `id` is the
 * dispatcher's, so a notice sent again leaves no second row.
 */
export const recordAppRead = defineOperation({
  id: 'recordAppRead',
  summary: "Records an app's query in the Registro de dados, for the person of its session.",
  edge: true,
  method: 'POST',
  path: '/api/app-reads',
  bodyLimit: 16 * 1024,
  input: {
    query: OnHost,
    body: z.strictObject({
      id: z.uuid(),
      query: z.string().max(QUERY_SQL_MAX),
      outcome: z.string().min(1).max(40),
      rows: z.int().nonnegative().nullable(),
      ms: z.int().nonnegative(),
    }),
  },
  success: { status: 204 },
  failures: ['APP_SESSION_INVALID', 'APP_ACCESS_REFUSED', 'APP_NOT_FOUND', 'DATABASE_UNAVAILABLE'],
})

/** Why a failed version did not enter: its code is the failure's, read by the screen (C48). */
export const AppVersionFailure = z.enum([
  'APP_VERSION_FAILED',
  'APP_VERSION_NOT_STARTING',
  'APP_MIGRATION_FAILED',
  'APP_MIGRATION_REFUSED',
  'APP_MIGRATION_CHANGED',
  'APP_DATA_NOT_FOUND',
  'APP_DATA_CHANGED',
  'APP_DATA_NAME_TAKEN',
  'NOT_IN_ROLE',
])
export type AppVersionFailure = z.infer<typeof AppVersionFailure>

export const AppVersion = z.object({
  id: AppVersionId,
  number: z.int().positive(),
  state: z.enum(['sending', 'ready', 'failed']),
  failure: AppVersionFailure.nullable(),
  sentBy: z.string().min(1),
  /** The sender's name; null once that person left the company. */
  sentByName: z.string().min(1).nullable(),
  createdAt: z.iso.datetime(),
  /** The version the Prévia and the Builder are on. */
  live: z.boolean(),
  /** The version who opens the app gets. */
  published: z.boolean(),
})
export type AppVersion = z.infer<typeof AppVersion>

export const OfProject = z.object({ companyId: CompanyId, projectId: ProjectId })
/** A Projeto of a company, as the Hub's subjects name one. */
export type OfProject = z.infer<typeof OfProject>

/**
 * One file of a version's folder, as the end of a Builder turn read it from the machine; the Hub
 * checks it against the manifest.
 */
export const VersionFileInput = z.object({
  path: z.string(),
  mediaType: z.string(),
  base64: z.base64(),
})
export type VersionFileInput = z.infer<typeof VersionFileInput>

export const listAppVersions = defineOperation({
  id: 'listAppVersions',
  summary: 'Lists the kept versions of a Projeto’s app, for any member.',
  method: 'GET',
  path: '/api/companies/{companyId}/projects/{projectId}/versions',
  bodyLimit: 1024,
  input: { params: OfProject },
  success: { status: 200, body: z.object({ versions: z.array(AppVersion) }) },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const publishAppVersion = defineOperation({
  id: 'publishAppVersion',
  summary:
    'Publishes a kept version of a Projeto’s app: who opens the app sees it; the Prévia stays.',
  method: 'PUT',
  path: '/api/companies/{companyId}/projects/{projectId}/published-version',
  bodyLimit: 1024,
  input: { params: OfProject, body: z.object({ number: z.int().positive() }) },
  success: { status: 200, body: z.object({ version: AppVersion }) },
  failures: [
    'NOT_FOUND',
    'APP_VERSION_NOT_FOUND',
    'CONNECTOR_NOT_GRANTED',
    'NOT_IN_ROLE',
    'APP_DATA_NOT_FOUND',
    'APP_DATA_CHANGED',
    'SESSION_REQUIRED',
    'DATABASE_UNAVAILABLE',
  ],
})

export const reassignApp = defineOperation({
  id: 'reassignApp',
  summary:
    'Gives a published app someone to answer for it, whose role publishes and who reaches what it declares; for who decides the requests.',
  method: 'PUT',
  path: '/api/companies/{companyId}/projects/{projectId}/app/publisher',
  bodyLimit: 1024,
  input: { params: OfProject, body: z.object({ personId: PersonId }).strict() },
  success: { status: 204 },
  failures: [
    'NOT_FOUND',
    'APP_PUBLISHER_NOT_IN_ROLE',
    'APP_PUBLISHER_NOT_REACHED',
    'CONNECTOR_NOT_GRANTED',
    'APP_DATA_NOT_FOUND',
    'MEMBER_NOT_FOUND',
    'APP_NOT_PUBLISHED',
    'SESSION_REQUIRED',
    'REQUEST_MALFORMED',
    'DATABASE_UNAVAILABLE',
  ],
})
