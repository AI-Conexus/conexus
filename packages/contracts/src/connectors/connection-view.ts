import { z } from 'zod'
import { LocalizedText } from '../core/localized-text.ts'
import { ConnectionSlug } from '../identity/address.ts'
import { PersonId } from '../identity/identity.ts'
import { LakeRunFailureCode } from '../lakehouse/lake-runs.ts'

/**
 * The states of a company's connection to an outside system (founder, C1). `REMOVING`: Desligar
 * began; nothing leaves this state but the connection itself, and nothing starts on it (#2336).
 */
export const CONNECTION_STATES = ['NEW', 'ACTIVE', 'NEEDS_REAUTH', 'REMOVING'] as const
export type ConnectionState = (typeof CONNECTION_STATES)[number]

export const ConnectionId = z.uuid().brand('ConnectionId')
export type ConnectionId = z.infer<typeof ConnectionId>

/** The name the company gives a connection at Ligar ("Matriz"): what tells two of a connector apart. */
export const ConnectionName = z.string().trim().min(1).max(60)

const Person = z.object({ id: PersonId, name: z.string() })

/** How the Hub reaches a company's database (decision 0092), fixed at Ligar. */
export const DATABASE_CONNECTIVITY_KINDS = ['CLOUDFLARE', 'DIRECT'] as const
export type DatabaseConnectivityKind = (typeof DATABASE_CONNECTIVITY_KINDS)[number]

/** The state of a database connection's table discovery: its reach, and its last round. */
export const DatabaseStatus = z.object({
  reach: z.enum(DATABASE_CONNECTIVITY_KINDS),
  /** `IDLE`: no round yet, or the last one ended well. */
  discovery: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('IDLE') }),
    z.object({ kind: z.literal('RUNNING') }),
    z.object({ kind: z.literal('FAILED'), code: LakeRunFailureCode }),
  ]),
})
export type DatabaseStatus = z.infer<typeof DatabaseStatus>

/** A connection as every member reads it: never a value of its credential (S41). */
export const Connection = z.object({
  id: ConnectionId,
  connector: z.string(),
  name: z.string(),
  slug: ConnectionSlug,
  connectorVersion: z.string(),
  state: z.enum(CONNECTION_STATES),
  // null: the stored linker does not resolve to a person.
  linkedBy: Person.nullable(),
  linkedAt: z.iso.datetime(),
  testedAt: z.iso.datetime().nullable(),
  // When this key was first refused; null while it works, and for a refusal older than the column.
  refusedAt: z.iso.datetime().nullable(),
  // null: nobody has tested it.
  testedBy: Person.nullable(),
  // The provider's account as it names it ("PADARIASOL"); null for a connector that reports none.
  account: z.object({ label: z.string() }).nullable(),
  // Only of a database connection; null for a connector of the kit.
  database: DatabaseStatus.nullable(),
})
export type Connection = z.infer<typeof Connection>

/** Why a 2xx did not read, never a value from it: past the Hub's cap, or each path whose type was not the one the kit reads. */
const Unread = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('TOO_LARGE'), limitBytes: z.number().int() }),
  z.object({
    kind: z.literal('SHAPE'),
    issues: z.array(z.object({ path: z.string(), expected: z.string(), received: z.string() })),
  }),
])

/** What the provider said, as it came (founder, 2026-10-29): its status, where its code and message sit, and its body with the request's secrets replaced; `reason` when a 2xx did not read. */
export const Native = z.object({
  status: z.number().int(),
  code: z.string().nullable(),
  message: z.string().nullable(),
  body: z.unknown(),
  reason: Unread.optional(),
})
export type Native = z.infer<typeof Native>

/** What Testar's one check answers, shown at that moment and never kept (founder, 2026-10-30): `native` is what the provider said (null: it said nothing, as a timeout). */
export const TestResult = z.discriminatedUnion('result', [
  z.object({ result: z.literal('WORKING'), connection: Connection }),
  z.object({ result: z.literal('AUTH_REFUSED'), native: Native, connection: Connection }),
  // The key was taken and the check read was refused: `read` is its label ("Empresas").
  z.object({
    result: z.literal('READ_REFUSED'),
    read: LocalizedText,
    native: Native,
    connection: Connection,
  }),
  z.object({ result: z.literal('UNREADABLE'), native: Native, connection: Connection }),
  z.object({ result: z.literal('UNREACHABLE'), native: Native.nullable(), connection: Connection }),
  // The check read got 429: `waitMs` is the wait the provider asked for, null when it named none.
  z.object({
    result: z.literal('BUSY'),
    native: Native,
    waitMs: z.number().int().nonnegative().nullable(),
    connection: Connection,
  }),
  // The provider refused the installation's app at a refresh: nothing about the connection changed.
  z.object({ result: z.literal('APP_REFUSED'), native: Native, connection: Connection }),
])
export type TestResult = z.infer<typeof TestResult>
