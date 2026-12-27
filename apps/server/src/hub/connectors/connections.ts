import { randomUUID } from 'node:crypto'
import type { ClientCredentialsAuth, Connector } from '@conexus/connectors'
import { CONNECTORS, connectorOf } from '@conexus/connectors'
import type {
  CompanyId,
  Connection,
  ConnectionDetail,
  ConnectionList,
  DatabaseReachKind,
} from '@conexus/hub-api'
import { ConnectionId, ConnectionName } from '@conexus/hub-api'
import { and, asc, eq, sql } from 'drizzle-orm'
import type { CommandTx, ReadTx } from '../../platform/database.ts'
import { allowIdle, transactionLock, violatedConstraint } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { Credential, open, seal } from '../../platform/seal.ts'
import { connectorEntryOf } from './catalog-subjects.ts'
import { recordConnection, recordRemoved } from './connection-records.ts'
import { databaseEntryOf, relinkDatabase, withDatabase } from './database.ts'
import { linkWithDiscovery, removeBridge } from './database-connections.ts'
import { notesOf } from './notes.ts'
import { revoked } from './revoke.ts'
import type { Deps, OfConnection, Viewer } from './rows.ts'
import {
  columns,
  databaseSourceOf,
  ofCompany,
  sealContext,
  sealedOf,
  viewIn,
  viewOf,
  whoOf,
} from './rows.ts'
import { newSlug } from './slugs.ts'
import { connection } from './tables.ts'

const NAME_KEY = 'connection_name_key'
// The longest Desligar's last transaction waits on the provider under its locks: a key's renewal
// and the revoke. The bridge's removal raises it itself.
const UNLINK_IDLE_MS = 60_000

/** Every member reads the catalog and the company's connections; nothing of a credential (S41). */
export function list(deps: Deps, viewer: Viewer): Promise<ConnectionList> {
  return deps.identity.readAs(whoOf(viewer), 'readConnections', async (tx, member) => {
    const rows = await tx
      .select(columns)
      .from(connection)
      .where(eq(connection.companyId, viewer.companyId))
      .orderBy(asc(connection.connectorId), asc(connection.linkedAt))
    return {
      connectors: [...CONNECTORS.map(connectorEntryOf), ...deps.databases.map(databaseEntryOf)],
      connections: await withDatabase(deps, tx, viewer.companyId, rows.map(viewOf)),
      mayManage: member.may('manageConnections'),
    }
  })
}

export type Link = Viewer & {
  connector: string
  name: string
  credential: Record<string, string>
  attemptKey: string
  reach?: DatabaseReachKind | undefined
}

/** The connector and its pasted-fields login; an OAuth connector links through its sign-in (sign-ins.ts). */
function pastedLogin(id: string) {
  const connector = connectorOf(id)
  if (connector?.auth.kind !== 'client_credentials') throw new Failure('CONNECTOR_UNKNOWN')
  return { connector, auth: connector.auth }
}

/** The pasted fields, trimmed, by the connector's own schema. */
function pastedOf(auth: ClientCredentialsAuth, credential: Record<string, string>) {
  const parsed = auth.credential.safeParse(
    Object.fromEntries(Object.entries(credential).map(([name, value]) => [name, value.trim()])),
  )
  if (!parsed.success) throw new Failure('CONNECTION_CREDENTIAL_INVALID')
  return parsed.data
}

/** The attempt's lock: a second command on the same key waits for the first one's transaction (code C37). */
export function lockAttempt(tx: CommandTx, companyId: CompanyId, attemptKey: string) {
  return transactionLock(tx, `conexus.connection:${companyId}:${attemptKey}`)
}

/**
 * Links the company to a connector (criterion 9): the attempt's lock, the admission, the fields by
 * the connector's own schema, then a replay compared with the sealed values (code C37). Nothing is
 * called: linking only seals and keeps.
 */
export async function link(deps: Deps, input: Link) {
  const source = deps.databases.find((each) => each.id === input.connector)
  if (source !== undefined)
    return linkWithDiscovery(deps, source, input, (tx) =>
      lockAttempt(tx, input.companyId, input.attemptKey),
    )
  // Before the transaction opens: a name the company must fix needs no lock and no admission.
  const name = ConnectionName.safeParse(input.name)
  if (!name.success) throw new Failure('CONNECTION_NAME_INVALID')
  return deps.identity.commandAs(whoOf(input), 'manageConnections', async (tx) => {
    await lockAttempt(tx, input.companyId, input.attemptKey)
    return linkIn(deps, tx, input, name.data)
  })
}

/**
 * The rest of `link` inside a transaction that holds the attempt's lock, for the one that also holds
 * a link's (U20). The caller admitted `manageConnections` in it.
 */
export async function linkIn(deps: Deps, tx: CommandTx, input: Link, name: string) {
  const { connector, auth } = pastedLogin(input.connector)
  const pasted = pastedOf(auth, input.credential)
  const [found] = await tx
    .select({ id: connection.id, connector: connection.connectorId, name: connection.name })
    .from(connection)
    .where(
      and(eq(connection.companyId, input.companyId), eq(connection.attemptKey, input.attemptKey)),
    )
  if (found !== undefined) {
    const id = ConnectionId.parse(found.id)
    const same =
      found.connector === connector.id &&
      found.name === name &&
      (await sealedText(deps, tx, { id, companyId: input.companyId, connector })) ===
        JSON.stringify(pasted)
    if (!same) throw new Failure('IDEMPOTENCY_CONFLICT')
    return { connection: await viewIn(tx, input, id), created: false }
  }
  const id = ConnectionId.parse(randomUUID())
  const sealed = seal(
    deps.sealKeys,
    sealContext({ id, companyId: input.companyId, connector }),
    Credential.parse(JSON.stringify(pasted)),
  )
  const slug = await newSlug(tx, { companyId: input.companyId, connectorId: connector.id, name })
  try {
    await tx.insert(connection).values({
      id,
      companyId: input.companyId,
      connectorId: connector.id,
      name,
      slug,
      connectorVersion: connector.version,
      state: 'NEW',
      sealed: Buffer.from(sealed.blob),
      keyId: sealed.keyId,
      linkedBy: input.person.id,
      linkedAt: sql`statement_timestamp()`,
      attemptKey: input.attemptKey,
    })
  } catch (error) {
    if (violatedConstraint(error) === NAME_KEY)
      throw new Failure('CONNECTION_NAME_TAKEN', { cause: error })
    throw error
  }
  await recordConnection(tx, { ...input, connectionId: id }, 'CONNECTION_LINKED', connector.id)
  return { connection: await viewIn(tx, input, id), created: true }
}

/**
 * Whether the new keys sign in to another account, by the fields that say which one; a connector
 * that declares none cannot be told apart, so it counts as another and is read whole again.
 */
function otherAccount(
  identifiedBy: readonly string[] | undefined,
  before: Record<string, string>,
  after: Record<string, string>,
) {
  return identifiedBy?.some((field) => before[field] !== after[field]) ?? true
}

/**
 * Conectar de novo for pasted fields (criterion 17): new fields sealed to the same row, NEW, a new
 * revision, who linked and when, and no last test. A Testar still running on the old fields
 * compares `linked_at` and writes nothing over it.
 */
export async function reconnect(
  deps: Deps,
  input: OfConnection & {
    credential: Record<string, string>
    reach?: DatabaseReachKind | undefined
  },
): Promise<Connection> {
  const source = await databaseSourceOf(deps, input)
  if (source !== undefined) {
    const view = await relinkDatabase(deps, source, input)
    // Through a bridge too: the discovery is what proves the new login. With a round open it waits
    // for that round's end (`lake-proof.ts`).
    await deps.discovery.start({ companyId: input.companyId, connectionId: input.connectionId })
    return view
  }
  const reconnected = await deps.identity.commandAs(
    whoOf(input),
    'manageConnections',
    async (tx) => {
      const [row] = await tx
        .select({ connector: connection.connectorId, state: connection.state })
        .from(connection)
        .where(ofCompany(input, input.connectionId))
        .for('no key update')
      if (row === undefined) throw new Failure('CONNECTION_NOT_FOUND')
      if (row.state === 'REMOVING') throw new Failure('CONNECTION_REMOVING')
      const { connector, auth } = pastedLogin(row.connector)
      const pasted = pastedOf(auth, input.credential)
      const id = input.connectionId
      const at = { id, companyId: input.companyId, connector }
      const before = JSON.parse(await sealedText(deps, tx, at))
      if (otherAccount(auth.identifiedBy, before, pasted))
        await deps.accountChanged(tx, id)
      const sealed = seal(
        deps.sealKeys,
        sealContext({ id, companyId: input.companyId, connector }),
        Credential.parse(JSON.stringify(pasted)),
      )
      const [updated] = await tx
        .update(connection)
        .set({
          sealed: Buffer.from(sealed.blob),
          keyId: sealed.keyId,
          state: 'NEW',
          revision: sql`${connection.revision} + 1`,
          linkedBy: input.person.id,
          linkedAt: sql`statement_timestamp()`,
          testedAt: null,
          testedBy: null,
          refusedAt: null,
        })
        .where(ofCompany(input, id))
        .returning(columns)
      if (updated === undefined) throw new Failure('CONNECTION_NOT_FOUND')
      return viewOf(updated)
    },
  )
  // The old keys' token is logged out after the write, as a warning if it fails (the executor logs it).
  await deps.limits.forget(input.connectionId)
  return reconnected
}

/** The sealed values as they were sealed, the connector's fields in its own order, to compare a replay. */
async function sealedText(
  deps: Deps,
  tx: ReadTx,
  row: { id: ConnectionId; companyId: CompanyId; connector: Connector },
): Promise<string> {
  return open(deps.sealKeys, sealContext(row), await sealedOf(tx, row.id)).reveal()
}

/**
 * Removes a connection and its seal; removing one already gone answers the same (criterion 13).
 * What goes outside the database does not come back with a rollback, so the connection is first
 * `REMOVING`, committed: nothing starts on it from then on, and a removal that fails leaves it so,
 * for Desligar to repeat (#2336). The lake copy empties next, each table dropped inside an admitted
 * commit of its own, so a repeat does only what is left; then one transaction holds the person's
 * role through the rest (security S8): the copy's last word (criterion 47; AWS out is a 503), then
 * the provider is asked to take the authorization back, and its refusal never stops the removal.
 */
export async function unlink(deps: Deps, input: Viewer & { connectionId: ConnectionId }) {
  const who = { personId: input.person.id, companyId: input.companyId }
  await deps.identity.commandAs(who, 'manageConnections', (tx) =>
    tx
      .update(connection)
      .set({ state: 'REMOVING', testedAt: null, testedBy: null })
      .where(ofCompany(input, input.connectionId)),
  )
  await deps.emptyCopy(input, (work) => deps.identity.commandAs(who, 'manageConnections', work))
  const { removed, revocation } = await deps.identity.commandAs(
    who,
    'manageConnections',
    async (tx) => {
      await allowIdle(tx, UNLINK_IDLE_MS)
      await deps.leaveCopy(input, tx)
      const revocation = await revoked(deps, input)
      await removeBridge(deps, tx, input)
      const rows = await tx
        .delete(connection)
        .where(ofCompany(input, input.connectionId))
        .returning({ connector: connection.connectorId })
      await recordRemoved(tx, input, rows)
      return { removed: rows.length > 0, revocation }
    },
  )
  await deps.limits.forget(input.connectionId)
  return { removed, revocation: removed ? revocation : ('NONE' as const) }
}

/** One connection, as every member reads it. */
export function detail(deps: Deps, input: OfConnection): Promise<ConnectionDetail> {
  return deps.identity.readAs(whoOf(input), 'readConnections', async (tx) => {
    const view = await viewIn(tx, input, input.connectionId)
    const [connection] = await withDatabase(deps, tx, input.companyId, [view])
    return { connection: connection ?? view, notes: await notesOf(tx, input) }
  })
}
