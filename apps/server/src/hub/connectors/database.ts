import { randomUUID } from 'node:crypto'
import type { DatabaseSource } from '@conexus/connectors'
import type {
  CompanyId,
  Connection,
  ConnectorEntry,
  DatabaseReachKind,
  DatabaseStatus,
} from '@conexus/hub-api'
import { ConnectionId, ConnectionName } from '@conexus/hub-api'
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Bridge } from '../../platform/cloudflare-bridges.ts'
import { BRIDGE_IDLE_MS } from '../../platform/cloudflare-bridges.ts'
import type { CommandTx, ReadTx } from '../../platform/database.ts'
import { allowIdle, memberScope, violatedConstraint } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { Credential, open, seal } from '../../platform/seal.ts'
import { categoryOf } from './catalog-subjects.ts'
import { recordConnection } from './connection-records.ts'
import type { DatabaseLogin } from './database-address.ts'
import { assertPublic, pastedOf } from './database-address.ts'
import { reachKinds, reachOf, writeReach } from './database-reach.ts'
import type { Deps, OfConnection, Viewer } from './rows.ts'
import { columns, ofCompany, sealContext, sealedOf, sealOf, viewOf, whoOf } from './rows.ts'
import { newSlug } from './slugs.ts'
import { connection } from './tables.ts'

/** A database source as the screen offers it, beside the kit's connectors (criterion 28). */
export function databaseEntryOf(source: DatabaseSource): ConnectorEntry {
  return {
    id: source.id,
    name: source.name,
    version: source.version,
    category: categoryOf(source.category),
    summary: source.summary,
    logo: source.logo,
    subjects: [],
    auth: 'client_credentials',
    lakeUnavailable: null,
    database: { defaultPort: source.defaultPort },
    fields: Object.entries(source.fields).map(([name, field]) => ({ name, ...field })),
  }
}

const BRIDGE_FIELDS = ['bridge_client_id', 'bridge_client_secret']

async function sealedFields(
  deps: Deps,
  tx: ReadTx,
  source: DatabaseSource,
  at: Readonly<{ id: ConnectionId; companyId: CompanyId }>,
): Promise<Record<string, string>> {
  const context = sealContext({ ...at, connector: sealOf(source) })
  const plain = open(deps.sealKeys, context, await sealedOf(tx, at.id)).reveal()
  return z.record(z.string(), z.string()).parse(JSON.parse(plain))
}

/** The fields a person pasted, without what the bridge added to the seal. */
function pastedPart(sealed: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(sealed).filter(([name]) => !BRIDGE_FIELDS.includes(name)),
  )
}

function sealedFor(
  deps: Deps,
  source: DatabaseSource,
  at: Readonly<{ id: ConnectionId; companyId: CompanyId }>,
  fields: Record<string, string>,
) {
  const context = sealContext({ ...at, connector: sealOf(source) })
  const sealed = seal(deps.sealKeys, context, Credential.parse(JSON.stringify(fields)))
  return { sealed: Buffer.from(sealed.blob), keyId: sealed.keyId }
}

function sameFields(a: Record<string, string>, b: Record<string, string>): boolean {
  const names = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...names].every((name) => a[name] === b[name])
}

export type LinkDatabase = Viewer & {
  name: string
  credential: Record<string, string>
  reach: DatabaseReachKind
  attemptKey: string
}

async function viewWithDatabase(tx: ReadTx, deps: Deps, viewer: Viewer, id: ConnectionId) {
  const [row] = await tx.select(columns).from(connection).where(ofCompany(viewer, id))
  if (row === undefined) throw new Failure('CONNECTION_NOT_FOUND')
  const view = viewOf(row)
  const [withReach] = await withDatabase(deps, tx, viewer.companyId, [view])
  return withReach ?? view
}

/** The replay of an attempt: the same request answers the connection it made (code C37). */
async function replayed(
  deps: Deps,
  tx: CommandTx,
  source: DatabaseSource,
  input: LinkDatabase & { name: string },
  pasted: DatabaseLogin,
) {
  const [found] = await tx
    .select({ id: connection.id, connector: connection.connectorId, name: connection.name })
    .from(connection)
    .where(
      and(eq(connection.companyId, input.companyId), eq(connection.attemptKey, input.attemptKey)),
    )
  if (found === undefined) return undefined
  const id = ConnectionId.parse(found.id)
  const same =
    found.connector === source.id &&
    found.name === input.name &&
    (await reachOf(tx, input.companyId, id))?.kind === input.reach &&
    sameFields(
      pastedPart(await sealedFields(deps, tx, source, { id, companyId: input.companyId })),
      pasted,
    )
  if (!same) throw new Failure('IDEMPOTENCY_CONFLICT')
  return { connection: await viewWithDatabase(tx, deps, input, id), created: false }
}

/**
 * The bridge is made only after the row's name is taken and under the attempt's lock, so a second
 * link of the same attempt waits, finds the row and makes none (criterion 44).
 */
async function insertDatabase(
  deps: Deps,
  tx: CommandTx,
  source: DatabaseSource,
  input: LinkDatabase & { name: string },
  pasted: DatabaseLogin,
  made: (bridge: Bridge) => void,
) {
  const id = ConnectionId.parse(randomUUID())
  const at = { id, companyId: input.companyId }
  const slug = await newSlug(tx, {
    companyId: input.companyId,
    connectorId: source.id,
    name: input.name,
  })
  try {
    await tx.insert(connection).values({
      id,
      companyId: input.companyId,
      connectorId: source.id,
      name: input.name,
      slug,
      connectorVersion: source.version,
      state: 'NEW',
      ...sealedFor(deps, source, at, pasted),
      linkedBy: input.person.id,
      linkedAt: sql`statement_timestamp()`,
      attemptKey: input.attemptKey,
    })
  } catch (error) {
    if (violatedConstraint(error) === 'connection_name_key')
      throw new Failure('CONNECTION_NAME_TAKEN', { cause: error })
    throw error
  }
  await allowIdle(tx, BRIDGE_IDLE_MS)
  const bridge = input.reach === 'CLOUDFLARE' ? await createBridge(deps, id, pasted) : null
  if (bridge !== null) {
    made(bridge)
    const { clientId, clientSecret } = bridge.token
    const fields = { ...pasted, bridge_client_id: clientId, bridge_client_secret: clientSecret }
    await tx
      .update(connection)
      .set(sealedFor(deps, source, at, fields))
      .where(ofCompany(input, id))
  }
  await writeReach(tx, { companyId: input.companyId, connectionId: id }, bridge)
  await recordConnection(tx, { ...input, connectionId: id }, 'CONNECTION_LINKED', source.id)
  return { connection: await viewWithDatabase(tx, deps, input, id), created: true }
}

async function createBridge(deps: Deps, id: ConnectionId, fields: DatabaseLogin): Promise<Bridge> {
  const target = { host: fields.host, port: Number(fields.port) }
  const made = await deps.bridges?.create(id, target)
  if (made?.kind !== 'DONE') throw new Failure('BRIDGE_UNAVAILABLE')
  deps.log.info({ connectionId: id }, 'BRIDGE_CREATED')
  return made.value
}

/** A link that did not commit leaves no bridge: unless the row is there after all, it goes. */
async function undoBridge(deps: Deps, viewer: Viewer, bridge: Bridge): Promise<void> {
  const id = ConnectionId.parse(bridge.record.connectionId)
  const kept = await deps.database.read(memberScope(whoOf(viewer)), (tx) =>
    tx.select({ id: connection.id }).from(connection).where(ofCompany(viewer, id)),
  )
  if (kept.length > 0) return
  const removed = await deps.bridges?.remove(bridge.record)
  if (removed?.kind !== 'DONE') deps.log.error({ connectionId: id }, 'BRIDGE_LEFT')
}

/** Links a database (criteria 15 to 17, 33, 34, 44): by the internet or by a bridge of its own. */
export async function linkDatabase(
  deps: Deps,
  source: DatabaseSource,
  input: LinkDatabase,
  lock: (tx: CommandTx) => Promise<unknown>,
) {
  const name = ConnectionName.safeParse(input.name)
  if (!name.success) throw new Failure('CONNECTION_NAME_INVALID')
  const named = { ...input, name: name.data }
  const pasted = pastedOf(source, input.credential)
  let made: Bridge | undefined
  try {
    return await deps.identity.commandAs(whoOf(input), 'manageConnections', async (tx) => {
      await lock(tx)
      if (input.reach === 'DIRECT') await assertPublic(deps, pasted)
      const again = await replayed(deps, tx, source, named, pasted)
      if (again !== undefined) return again
      return insertDatabase(deps, tx, source, named, pasted, (bridge) => {
        made = bridge
      })
    })
  } catch (error) {
    if (made !== undefined) await undoBridge(deps, input, made)
    throw error
  }
}

/**
 * Conectar de novo for a database: the database, user and password may change; the bridge keeps its
 * destination and the reach is fixed (Q2). NEW until the next discovery, and a discovery running
 * on the old login writes nothing over it.
 */
export async function relinkDatabase(
  deps: Deps,
  source: DatabaseSource,
  input: OfConnection & {
    credential: Record<string, string>
    reach?: DatabaseReachKind | undefined
  },
): Promise<Connection> {
  const pasted = pastedOf(source, input.credential)
  return deps.identity.commandAs(whoOf(input), 'manageConnections', async (tx) => {
    const id = input.connectionId
    const at = { id, companyId: input.companyId }
    const [row] = await tx
      .select({ state: connection.state })
      .from(connection)
      .where(ofCompany(input, id))
      .for('update')
    const reach = await reachOf(tx, input.companyId, id)
    if (row === undefined || reach === undefined) throw new Failure('CONNECTION_NOT_FOUND')
    if (row.state === 'REMOVING') throw new Failure('CONNECTION_REMOVING')
    if (input.reach !== undefined && input.reach !== reach.kind) throw new Failure('REACH_FIXED')
    const before = await sealedFields(deps, tx, source, at)
    let fields: Record<string, string> = pasted
    if (reach.kind === 'CLOUDFLARE') {
      if (pasted.host !== before.host || pasted.port !== before.port)
        throw new Failure('REACH_FIXED')
      const token = Object.fromEntries(BRIDGE_FIELDS.map((name) => [name, before[name] ?? '']))
      fields = { ...pasted, ...token }
    } else await assertPublic(deps, pasted)
    // Another database; another user or password of the same one reads the same tables.
    const same = ['host', 'port', 'database'] as const
    if (same.some((name) => pasted[name] !== before[name])) await deps.accountChanged(tx, id)
    await tx
      .update(connection)
      .set({
        ...sealedFor(deps, source, at, fields),
        state: 'NEW',
        revision: sql`${connection.revision} + 1`,
        linkedBy: input.person.id,
        linkedAt: sql`statement_timestamp()`,
        testedAt: null,
        testedBy: null,
        refusedAt: null,
      })
      .where(ofCompany(input, id))
    return viewWithDatabase(tx, deps, input, id)
  })
}

const IDLE = { kind: 'IDLE' } as const

/** The database connections among `views`, with their reach and the state of their last discovery. */
export async function withDatabase(
  deps: Deps,
  tx: ReadTx,
  companyId: CompanyId,
  views: readonly Connection[],
): Promise<Connection[]> {
  const kinds = await reachKinds(tx, companyId)
  if (kinds.size === 0) return [...views]
  const linked = await tx
    .select({ id: connection.id, linkedAt: connection.linkedAt })
    .from(connection)
    .where(eq(connection.companyId, companyId))
  const rounds = await deps.discovery.states(
    tx,
    new Map(
      linked
        .filter((each) => kinds.has(each.id))
        .map((each) => [ConnectionId.parse(each.id), each.linkedAt] as const),
    ),
  )
  return views.map((view) => {
    const reach = kinds.get(view.id)
    if (reach === undefined) return view
    const database: DatabaseStatus = { reach, discovery: rounds.get(view.id) ?? IDLE }
    return { ...view, database }
  })
}
