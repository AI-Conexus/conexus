import { z } from 'zod'
import { CompanyId } from './companies.ts'
import {
  Connection,
  ConnectionId,
  DATABASE_REACH_KINDS,
  Native,
  TestResult,
} from './connection-view.ts'
import { LocalizedText } from './localized-text.ts'
import { defineOperation } from './operation.ts'

export type { ConnectionState } from './connection-view.ts'
export {
  CONNECTION_STATES,
  Connection,
  ConnectionId,
  ConnectionName,
  DATABASE_REACH_KINDS,
  type DatabaseReachKind,
  DatabaseStatus,
  Native,
  TestResult,
} from './connection-view.ts'

/** A connector's id, the kit's own form (`packages/connector-sdk/src/definition.ts`); the server checks it against the kit. */
export const ConnectorId = z
  .string()
  .regex(/^[a-z][a-z0-9-]{1,31}$/)
  .brand('ConnectorId')
export type ConnectorId = z.infer<typeof ConnectorId>

/** The most connections one conversation, automation or agent reads at once. */
export const CONNECTIONS_MAX = 50

/** An OAuth authorization between its start and its return; it travels only in the provider's `state`. */
export const ConnectionSignInId = z.uuid().brand('ConnectionSignInId')
export type ConnectionSignInId = z.infer<typeof ConnectionSignInId>

/** What an operation does to the provider's data, as a role's screen says it: reads, writes, deletes. */
export const OperationEffect = z.enum(['READ', 'WRITE', 'DESTROY'])
export type OperationEffect = z.infer<typeof OperationEffect>

/**
 * A subject of the kit with its operations, for the screens that choose among them (a role, an
 * agent's tools). `door` marks a read of what the company has of its own, the free query's kind.
 */
const ConnectorSubject = z.object({
  id: z.string(),
  label: LocalizedText,
  operations: z.array(
    z.object({
      id: z.string(),
      label: LocalizedText,
      summary: LocalizedText,
      effect: OperationEffect,
      door: z.boolean(),
    }),
  ),
})

/** A read of a connection a Projeto offers, for the panel of an agent to choose from. */
export const OfferedRead = z.object({
  operation: z.string(),
  label: z.string(),
  summary: z.string(),
  /** `false`: the role of whoever edits the agent does not use this read, so the screen shows it and does not let it be chosen. Absent means yes. */
  allowed: z.boolean().optional(),
})

/** Why the lake is not offered for a connector (T.5, U16): a login only one place may hold, or no table declared. */
export const LakeUnavailable = z.enum(['NO_TABLES', 'EXCLUSIVE_CREDENTIAL'])
export type LakeUnavailable = z.infer<typeof LakeUnavailable>

/** A connector of the kit's catalog, as the screen offers it: its fields by their labels, help and visibility. */
export const ConnectorEntry = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  category: LocalizedText,
  summary: LocalizedText,
  // The kit's SVG, shown by the screen as a data: image.
  logo: z.string(),
  // What the kit offers to choose among: a role's screen and an agent's tools read it.
  subjects: z.array(ConnectorSubject),
  /** A database source links by a reach and a port beside its fields; null for a connector of the kit. */
  database: z.object({ defaultPort: z.number().int() }).nullable(),
  // How the company links it: pasted fields, or a trip to the provider (`fields` empty).
  auth: z.enum(['client_credentials', 'oauth2_code']),
  /** Why none of its tables can be copied to the lake, or null when they can: the Hub's one rule for the lake, read by Dados. */
  lakeUnavailable: LakeUnavailable.nullable(),
  fields: z.array(
    z.object({
      name: z.string(),
      label: LocalizedText,
      maxLength: z.number().int(),
      help: z.object({ text: LocalizedText, url: z.url() }),
      visible: z.boolean(),
    }),
  ),
})
export type ConnectorEntry = z.infer<typeof ConnectorEntry>

export const ConnectionList = z.object({
  connectors: z.array(ConnectorEntry),
  connections: z.array(Connection),
  mayManage: z.boolean(),
})
export type ConnectionList = z.infer<typeof ConnectionList>

/** The pasted fields, by the connector's names; the Hub checks them by the connector's own schema. */
const PastedCredential = z
  .record(z.string().max(64), z.string().max(4096))
  .refine((fields) => Object.keys(fields).length <= 8)

/** What linking or relinking a database refuses beyond the fields' own shape. */
const DATABASE_LINK_FAILURES = [
  'ADDRESS_NOT_PUBLIC',
  'ADDRESS_NOT_IPV4',
  'ADDRESS_MALFORMED',
  'PORT_NOT_REACHABLE',
  'BRIDGE_UNAVAILABLE',
] as const

const InCompany = z.object({ companyId: CompanyId })
export const OfConnection = InCompany.extend({ connectionId: ConnectionId })
const OfSignIn = InCompany.extend({ signInId: ConnectionSignInId })
export const READ_FAILURES = ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'] as const

export const listConnections = defineOperation({
  id: 'listConnections',
  summary: 'Lists the connectors a company may link and its connections, with no credential.',
  method: 'GET',
  path: '/api/companies/{companyId}/connections',
  bodyLimit: 1024,
  input: { params: InCompany },
  success: { status: 200, body: ConnectionList },
  failures: READ_FAILURES,
})

export const linkConnection = defineOperation({
  id: 'linkConnection',
  summary:
    'Links the company to a connector by the fields it pastes, sealing them, with no call to the provider.',
  method: 'POST',
  path: '/api/companies/{companyId}/connections',
  bodyLimit: 16 * 1024,
  input: {
    params: InCompany,
    body: z.object({
      connector: z.string().max(64),
      name: z.string(),
      credential: PastedCredential,
      // A database source alone: how the Hub reaches it.
      reach: z.enum(DATABASE_REACH_KINDS).optional(),
    }),
  },
  attemptKey: true,
  success: { status: 201, body: z.object({ connection: Connection }) },
  failures: [
    ...READ_FAILURES,
    'CONNECTOR_UNKNOWN',
    'CONNECTION_CREDENTIAL_INVALID',
    'CONNECTION_NAME_INVALID',
    'CONNECTION_NAME_TAKEN',
    'IDEMPOTENCY_CONFLICT',
    ...DATABASE_LINK_FAILURES,
  ],
})

/** How long one call to a provider may take, the login included (the failure table: 10 s). */
export const CALL_DEADLINE_MS = 10_000

/**
 * An exchange's or a refresh's own deadline, never what is left of a Testar: once the provider has
 * turned the refresh token, its answer must reach `store` (under the lease's 30 s).
 */
export const GRANT_DEADLINE_MS = 10_000

/** The longest Testar takes: up to two tokens and two check calls; the browser waits past it. */
export const TEST_LONGEST_MS = 2 * (GRANT_DEADLINE_MS + CALL_DEADLINE_MS)

export const testConnection = defineOperation({
  id: 'testConnection',
  summary: "Gets the connection's token and sends the connector's one check read.",
  method: 'POST',
  path: '/api/companies/{companyId}/connections/{connectionId}/test',
  bodyLimit: 1024,
  input: { params: OfConnection },
  success: { status: 200, body: TestResult },
  failures: [...READ_FAILURES, 'CONNECTION_NOT_FOUND', 'SEAL_REFUSED', 'CONNECTOR_NOT_CONFIGURED'],
})

/** Who said yes to a note: `NONE` when no approval was recorded. */
export const NoteApproval = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('NONE') }),
  z.object({ kind: z.literal('PERSON'), name: z.string() }),
])
export type NoteApproval = z.infer<typeof NoteApproval>

/** What the Builder proved about a connection's system: names and codes, never a value (founder, J1). */
export const ConnectionNote = z.object({
  concept: z.string().min(1).max(120),
  mapping: z.string().min(1).max(500),
  provedAt: z.iso.datetime(),
  provedRows: z.int().nonnegative(),
  writtenBy: z.string(),
  approval: NoteApproval,
})
export type ConnectionNote = z.infer<typeof ConnectionNote>

/** One connection, as every member reads it, with the Builder's notebook. */
export const ConnectionDetail = z.object({
  connection: Connection,
  notes: z.array(ConnectionNote),
})
export type ConnectionDetail = z.infer<typeof ConnectionDetail>

export const getConnection = defineOperation({
  id: 'getConnection',
  summary: 'Reads one connection, with no credential.',
  method: 'GET',
  path: '/api/companies/{companyId}/connections/{connectionId}',
  bodyLimit: 1024,
  input: { params: OfConnection },
  success: { status: 200, body: ConnectionDetail },
  failures: [...READ_FAILURES, 'CONNECTION_NOT_FOUND'],
})

/**
 * What Desligar did at the provider: `NONE` when the connector declares no revoke (or the
 * connection was already gone), `REVOKED` when the provider took the authorization back, else why
 * it stayed: refused, unreachable, or never sent because the sealed keys would not open.
 */
export const Revocation = z.enum(['NONE', 'REVOKED', 'REFUSED', 'UNREACHABLE', 'NOT_SENT'])
export type Revocation = z.infer<typeof Revocation>

export const unlinkConnection = defineOperation({
  id: 'unlinkConnection',
  summary:
    'Removes a connection and its sealed fields, after asking the provider to take the authorization back when the connector can; removing it again answers the same.',
  method: 'DELETE',
  path: '/api/companies/{companyId}/connections/{connectionId}',
  bodyLimit: 1024,
  input: { params: OfConnection },
  success: { status: 200, body: z.object({ revocation: Revocation }) },
  failures: [
    ...READ_FAILURES,
    'COPY_AWS_UNAVAILABLE',
    'BRIDGE_UNAVAILABLE',
    'BRIDGE_RECORD_MISMATCH',
  ],
})

export const startConnectionSignIn = defineOperation({
  id: 'startConnectionSignIn',
  summary:
    'Starts an authorization at an OAuth connector, for a new connection or to connect one again, and gives the address to open.',
  method: 'POST',
  path: '/api/companies/{companyId}/connection-sign-ins',
  bodyLimit: 1024,
  input: {
    params: InCompany,
    body: z.union([
      z.strictObject({ connector: z.string().max(64), name: z.string().max(240) }),
      z.strictObject({ connectionId: ConnectionId }),
    ]),
  },
  // The sign-in's id travels only in the address's `state`.
  success: { status: 201, body: z.object({ url: z.url() }) },
  failures: [
    ...READ_FAILURES,
    'CONNECTOR_UNKNOWN',
    'CONNECTOR_NOT_CONFIGURED',
    'CONNECTION_NAME_INVALID',
    'CONNECTION_NAME_TAKEN',
    'CONNECTION_NOT_FOUND',
  ],
})

/** How an authorization ended: linked, or what the provider (or the person, CANCELLED) said; `connector` names it for the screen. */
export const SignInCompleted = z.discriminatedUnion('result', [
  z.object({ result: z.literal('LINKED'), connection: Connection }),
  z.object({
    result: z.enum(['REFUSED', 'APP_REFUSED', 'UNREADABLE']),
    connector: z.string(),
    native: Native,
  }),
  z.object({ result: z.literal('UNREACHABLE'), connector: z.string(), native: Native.nullable() }),
  z.object({ result: z.literal('CANCELLED'), connector: z.string() }),
])
export type SignInCompleted = z.infer<typeof SignInCompleted>

export const completeConnectionSignIn = defineOperation({
  id: 'completeConnectionSignIn',
  summary:
    'Completes an authorization with the code the provider sent back, or ends it when the person refused or the provider sent an error back; spent once.',
  method: 'POST',
  path: '/api/companies/{companyId}/connection-sign-ins/{signInId}',
  bodyLimit: 4096,
  input: {
    params: OfSignIn,
    body: z.union([
      z.strictObject({ code: z.string().min(1).max(2048) }),
      z.strictObject({ refused: z.literal(true) }),
      z.strictObject({
        error: z.string().min(1).max(256),
        description: z.string().max(1024).optional(),
      }),
    ]),
  },
  success: { status: 200, body: SignInCompleted },
  failures: [
    ...READ_FAILURES,
    'CONNECTION_SIGN_IN_EXPIRED',
    'CONNECTION_ACCOUNT_ELSEWHERE',
    'CONNECTION_NAME_TAKEN',
    'CONNECTION_NOT_FOUND',
    'CONNECTOR_NOT_CONFIGURED',
    'SEAL_REFUSED',
  ],
})

export const reconnectConnection = defineOperation({
  id: 'reconnectConnection',
  summary:
    'Replaces the pasted fields of a connection, keeping its id and name, with no call to the provider.',
  method: 'PUT',
  path: '/api/companies/{companyId}/connections/{connectionId}/credential',
  bodyLimit: 16 * 1024,
  input: {
    params: OfConnection,
    body: z.object({
      credential: PastedCredential,
      // A database source alone; a reach other than the connection's is refused.
      reach: z.enum(DATABASE_REACH_KINDS).optional(),
    }),
  },
  success: { status: 200, body: z.object({ connection: Connection }) },
  failures: [
    ...READ_FAILURES,
    'CONNECTION_NOT_FOUND',
    'CONNECTION_CREDENTIAL_INVALID',
    'CONNECTOR_UNKNOWN',
    'REACH_FIXED',
    ...DATABASE_LINK_FAILURES,
  ],
})

export const discoverConnectionTables = defineOperation({
  id: 'discoverConnectionTables',
  summary:
    "Starts a round that lists a database connection's tables (Testar and Reler as tabelas).",
  method: 'POST',
  path: '/api/companies/{companyId}/connections/{connectionId}/discover',
  bodyLimit: 1024,
  input: { params: OfConnection },
  success: { status: 202, body: z.object({}) },
  failures: [
    ...READ_FAILURES,
    'CONNECTION_NOT_FOUND',
    'CONNECTOR_UNKNOWN',
    'COPY_RUN_OPEN',
    'COPY_LAKE_NOT_READY',
    'COPY_AWS_UNAVAILABLE',
  ],
})

export const readBridgeCommand = defineOperation({
  id: 'readBridgeCommand',
  summary:
    "The command the company's IT runs to open the bridge; read from Cloudflare, never kept.",
  method: 'GET',
  path: '/api/companies/{companyId}/connections/{connectionId}/bridge-command',
  bodyLimit: 1024,
  input: { params: OfConnection },
  success: { status: 200, body: z.object({ command: z.string() }) },
  failures: [
    ...READ_FAILURES,
    'CONNECTION_NOT_FOUND',
    'BRIDGE_UNAVAILABLE',
    'BRIDGE_NOT_APPLICABLE',
  ],
})
