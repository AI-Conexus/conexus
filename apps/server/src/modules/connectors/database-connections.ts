import { BRIDGE_IDLE_MS } from '../../infra/cloudflare/cloudflare-bridges.ts'
import type { CommandTx } from '../../infra/database/database.ts'
import { allowIdle } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import type { LinkDatabase } from './database.ts'
import { linkDatabase } from './database.ts'
import { reachOf } from './database-connectivity.ts'
import { refuseRemoving } from './removing.ts'
import type { Deps, OfConnection } from './rows.ts'
import { databaseSourceOf, ofCompany, viewIn, whoOf } from './rows.ts'
import { connection } from './schema.ts'

/** Links a database and, through the internet, starts its first discovery. */
export async function linkWithDiscovery(
  deps: Deps,
  source: Deps['databases'][number],
  input: Omit<LinkDatabase, 'reach'> & { reach?: LinkDatabase['reach'] | undefined },
  lock: (tx: CommandTx) => Promise<unknown>,
) {
  const reach = input.reach ?? 'CLOUDFLARE'
  const made = await linkDatabase(deps, source, { ...input, reach }, lock)
  // By a bridge the command has not run yet: the first discovery is Testar's.
  if (made.created && reach === 'DIRECT')
    await deps.discovery.start({ companyId: input.companyId, connectionId: made.connection.id })
  return made
}

/**
 * A bridged connection's Cloudflare resources go before its row does, the row held so a second
 * Desligar waits and finds them gone; Cloudflare not answering keeps the connection.
 */
export async function removeBridge(deps: Deps, tx: CommandTx, input: OfConnection) {
  await tx
    .select({ id: connection.id })
    .from(connection)
    .where(ofCompany(input, input.connectionId))
    .for('update')
  const reach = await reachOf(tx, input.companyId, input.connectionId)
  if (reach?.kind !== 'CLOUDFLARE') return
  await allowIdle(tx, BRIDGE_IDLE_MS)
  const removed = await deps.bridges?.remove(reach.record)
  if (removed?.kind === 'MISMATCH') throw new Failure('BRIDGE_RECORD_MISMATCH')
  if (removed?.kind !== 'DONE') throw new Failure('BRIDGE_UNAVAILABLE')
  deps.log.info({ connectionId: input.connectionId }, 'BRIDGE_DELETED')
}

/** Testar and Reler as tabelas of a database connection (criterion 19): one discovery round, one at a time. */
export async function discover(deps: Deps, input: OfConnection): Promise<void> {
  if ((await databaseSourceOf(deps, input)) === undefined) throw new Failure('CONNECTOR_UNKNOWN')
  await deps.identity.commandAs(whoOf(input), 'manageConnections', async (tx) => {
    await viewIn(tx, input, input.connectionId)
    await refuseRemoving(tx, input)
  })
  const started = await deps.discovery.start({
    companyId: input.companyId,
    connectionId: input.connectionId,
  })
  if (started === 'GONE') throw new Failure('CONNECTION_NOT_FOUND')
  if (started === 'REMOVING') throw new Failure('CONNECTION_REMOVING')
  if (started === 'RUN_OPEN') throw new Failure('COPY_RUN_OPEN')
  if (started === 'LAKE_NOT_READY') throw new Failure('COPY_LAKE_NOT_READY')
}

/** The command the company's IT runs (criterion 35): read from Cloudflare each time, never kept. */
export async function bridgeCommand(deps: Deps, input: OfConnection): Promise<string> {
  const reach = await deps.identity.commandAs(whoOf(input), 'manageConnections', async (tx) => {
    const found = await reachOf(tx, input.companyId, input.connectionId)
    if (found === undefined) {
      await viewIn(tx, input, input.connectionId)
      throw new Failure('BRIDGE_NOT_APPLICABLE')
    }
    return found
  })
  if (reach.kind !== 'CLOUDFLARE') throw new Failure('BRIDGE_NOT_APPLICABLE')
  const command = await deps.bridges?.command(reach.record)
  if (command?.kind !== 'DONE') throw new Failure('BRIDGE_UNAVAILABLE')
  return command.value
}
