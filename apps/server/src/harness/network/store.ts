import { randomUUID } from 'node:crypto'
import type {
  CompanyId,
  CompanyNetworkDomain,
  ConversationId,
  NetworkOpened,
  PersonId,
} from '@conexus/hub-api'
import { CompanyNetworkOpen, NetworkDomain, NetworkDomainId } from '@conexus/hub-api'
import { and, asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { IdentityPorts } from '../../hub/identity/public.ts'
import { memberNameColumn } from '../../hub/identity/public.ts'
import type { CommandTx, Database, ReadTx } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { Failure } from '../../platform/failure.ts'
import { companyNetworkDomain, companyNetworkOpen, conversationNetworkDomain } from './tables.ts'

const COMPANY_LIST = 'a lista de internet da empresa'

const REFUSED_AS = {
  manageNetwork: COMPANY_LIST,
  openConversationNetwork: COMPANY_LIST,
  openAllNetwork: 'a internet toda da empresa',
} as const

export type NetworkStore = {
  /** What the conversation's machine reaches beyond the development list, or the whole internet. */
  opened(where: { companyId: CompanyId; conversationId: ConversationId }): Promise<NetworkOpened>
  /**
   * Opens what a person allowed on the card; refused unless their role holds the scope's action now:
   * `openConversationNetwork` for the conversation, `manageNetwork` for the company.
   */
  grant(grant: {
    scope: 'CONVERSATION' | 'COMPANY'
    companyId: CompanyId
    conversationId: ConversationId
    personId: PersonId
    domains: readonly NetworkDomain[]
    reason: string
  }): Promise<void>
  forget(where: { companyId: CompanyId; conversationId: ConversationId }): Promise<void>
  /**
   * Notifies after a domain leaves a company's list, and after every `closeAll`, even one that
   * found the internet already off.
   */
  onRemoved(listener: (companyId: CompanyId) => void): () => void
}

type Asker = { companyId: CompanyId; personId: PersonId }

export type CompanyList = {
  list(who: Asker): Promise<CompanyNetworkDomain[]>
  add(who: Asker, input: { domain: NetworkDomain; reason: string }): Promise<CompanyNetworkDomain>
  remove(who: Asker, id: NetworkDomainId): Promise<void>
  readOpenAll(who: Asker): Promise<CompanyNetworkOpen | null>
  openAll(who: Asker): Promise<CompanyNetworkOpen>
  closeAll(who: Asker): Promise<void>
}

type Deps = { database: Database; identity: IdentityPorts; log: FailureLog }

type Removals = Set<(companyId: CompanyId) => void>

const Row = z.object({
  id: NetworkDomainId,
  domain: NetworkDomain,
  reason: z.string(),
  grantedBy: z.string().nullable(),
  grantedAt: z.date().transform((at) => at.toISOString()),
})

const columns = {
  id: companyNetworkDomain.id,
  domain: companyNetworkDomain.domain,
  reason: companyNetworkDomain.reason,
  grantedBy: memberNameColumn(companyNetworkDomain.companyId, companyNetworkDomain.grantedBy),
  grantedAt: companyNetworkDomain.grantedAt,
}

function hubScopeOf(companyId: CompanyId) {
  return { kind: 'COMPANY', companyId, personId: null } as const
}

/** Admits the writer and runs the work in that transaction; a role without the action is not in role. */
async function writeAs<T>(
  identity: IdentityPorts,
  who: Asker,
  action: keyof typeof REFUSED_AS,
  work: (tx: CommandTx) => Promise<T>,
): Promise<T> {
  try {
    return await identity.commandAs(who, action, work)
  } catch (error) {
    if (error instanceof Failure && error.details.reason === 'FORBIDDEN')
      throw new Failure('NOT_IN_ROLE', { named: { operation: REFUSED_AS[action] }, cause: error })
    throw error
  }
}

function insertCompany(
  tx: CommandTx,
  who: Asker,
  domains: readonly NetworkDomain[],
  reason: string,
) {
  const { companyId, personId: grantedBy } = who
  return tx
    .insert(companyNetworkDomain)
    .values(domains.map((domain) => ({ id: randomUUID(), companyId, domain, reason, grantedBy })))
    .onConflictDoNothing({
      target: [companyNetworkDomain.companyId, companyNetworkDomain.domain],
    })
}

function insertConversation(
  tx: CommandTx,
  who: Asker & { conversationId: ConversationId },
  domains: readonly NetworkDomain[],
  reason: string,
) {
  return tx
    .insert(conversationNetworkDomain)
    .values(domains.map((domain) => ({ ...who, domain, reason })))
    .onConflictDoNothing({
      target: [conversationNetworkDomain.conversationId, conversationNetworkDomain.domain],
    })
}

function domainsIn(tx: ReadTx, companyId: CompanyId, conversationId: ConversationId) {
  return tx
    .select({ domain: companyNetworkDomain.domain })
    .from(companyNetworkDomain)
    .where(eq(companyNetworkDomain.companyId, companyId))
    .union(
      tx
        .select({ domain: conversationNetworkDomain.domain })
        .from(conversationNetworkDomain)
        .where(
          and(
            eq(conversationNetworkDomain.companyId, companyId),
            eq(conversationNetworkDomain.conversationId, conversationId),
          ),
        ),
    )
}

async function openAllOf(tx: ReadTx, companyId: CompanyId): Promise<CompanyNetworkOpen | null> {
  const [row] = await tx
    .select({
      openedBy: memberNameColumn(companyNetworkOpen.companyId, companyNetworkOpen.openedBy),
      openedAt: companyNetworkOpen.openedAt,
    })
    .from(companyNetworkOpen)
    .where(eq(companyNetworkOpen.companyId, companyId))
  if (row === undefined) return null
  return CompanyNetworkOpen.parse({ ...row, openedAt: row.openedAt.toISOString() })
}

function logGranted(
  log: FailureLog,
  companyId: CompanyId,
  scope: 'CONVERSATION' | 'COMPANY',
  domainCount: number,
) {
  log.info({ companyId, scope, domains: domainCount }, 'NETWORK_DOMAIN_GRANTED')
}

type DomainList = Pick<CompanyList, 'list' | 'add' | 'remove'>

function companyList({ identity, log }: Deps, removals: Removals): DomainList {
  return {
    list(who) {
      return identity.readAs(who, 'readNetwork', async (tx) => {
        const rows = await tx
          .select(columns)
          .from(companyNetworkDomain)
          .where(eq(companyNetworkDomain.companyId, who.companyId))
          .orderBy(asc(companyNetworkDomain.domain))
        return rows.map((row) => Row.parse(row))
      })
    },

    async add(who, input) {
      const added = await writeAs(identity, who, 'manageNetwork', async (tx) => {
        // A removal may commit between the insert that found the domain and the read of it.
        for (;;) {
          await insertCompany(tx, who, [input.domain], input.reason)
          const [row] = await tx
            .select(columns)
            .from(companyNetworkDomain)
            .where(
              and(
                eq(companyNetworkDomain.companyId, who.companyId),
                eq(companyNetworkDomain.domain, input.domain),
              ),
            )
          if (row !== undefined) return Row.parse(row)
        }
      })
      logGranted(log, who.companyId, 'COMPANY', 1)
      return added
    },

    async remove(who, id) {
      await writeAs(identity, who, 'manageNetwork', async (tx) => {
        const gone = await tx
          .delete(companyNetworkDomain)
          .where(
            and(eq(companyNetworkDomain.companyId, who.companyId), eq(companyNetworkDomain.id, id)),
          )
          .returning({ id: companyNetworkDomain.id })
        if (gone.length === 0)
          throw new Failure('NOT_FOUND', { details: { reason: 'UNKNOWN_DOMAIN' } })
      })
      log.info({ companyId: who.companyId }, 'NETWORK_DOMAIN_REMOVED')
      for (const listener of removals) listener(who.companyId)
    },
  }
}

type OpenAllSwitch = Pick<CompanyList, 'readOpenAll' | 'openAll' | 'closeAll'>

function openAllSwitch({ identity, log }: Deps, removals: Removals): OpenAllSwitch {
  return {
    readOpenAll(who) {
      return identity.readAs(who, 'readNetwork', async (tx) => {
        return openAllOf(tx, who.companyId)
      })
    },

    async openAll(who) {
      const { companyId, personId: openedBy } = who
      const opened = await writeAs(identity, who, 'openAllNetwork', async (tx) => {
        // A close may commit between the insert that found the row and the read of it.
        for (;;) {
          await tx
            .insert(companyNetworkOpen)
            .values({ companyId, openedBy })
            .onConflictDoNothing({ target: companyNetworkOpen.companyId })
          const open = await openAllOf(tx, companyId)
          if (open !== null) return open
        }
      })
      log.info({ companyId }, 'NETWORK_ALL_OPENED')
      return opened
    },

    async closeAll(who) {
      const { companyId } = who
      await writeAs(identity, who, 'openAllNetwork', async (tx) => {
        await tx.delete(companyNetworkOpen).where(eq(companyNetworkOpen.companyId, companyId))
      })
      log.info({ companyId }, 'NETWORK_ALL_CLOSED')
      for (const listener of removals) listener(companyId)
    },
  }
}

function machineSide({ database, identity, log }: Deps, removals: Removals): NetworkStore {
  return {
    opened({ companyId, conversationId }) {
      return database.read(hubScopeOf(companyId), async (tx): Promise<NetworkOpened> => {
        const [openToAll] = await tx
          .select({ companyId: companyNetworkOpen.companyId })
          .from(companyNetworkOpen)
          .where(eq(companyNetworkOpen.companyId, companyId))
        if (openToAll !== undefined) return { kind: 'ALL' }
        const rows = await domainsIn(tx, companyId, conversationId)
        return { kind: 'LIST', hosts: rows.map((row) => NetworkDomain.parse(row.domain)) }
      })
    },

    async grant({ scope, companyId, conversationId, personId, domains, reason }) {
      const who = { companyId, personId }
      switch (scope) {
        case 'COMPANY':
          await writeAs(identity, who, 'manageNetwork', async (tx) => {
            await insertCompany(tx, who, domains, reason)
          })
          break
        case 'CONVERSATION':
          await writeAs(identity, who, 'openConversationNetwork', async (tx) => {
            await insertConversation(tx, { ...who, conversationId }, domains, reason)
          })
          break
        default:
          return scope satisfies never
      }
      logGranted(log, companyId, scope, domains.length)
    },

    async forget({ companyId, conversationId }) {
      await database.command(hubScopeOf(companyId), (tx) =>
        tx
          .delete(conversationNetworkDomain)
          .where(
            and(
              eq(conversationNetworkDomain.companyId, companyId),
              eq(conversationNetworkDomain.conversationId, conversationId),
            ),
          ),
      )
    },

    onRemoved(listener) {
      removals.add(listener)
      return () => {
        removals.delete(listener)
      }
    },
  }
}

export function createNetworkStore(deps: Deps) {
  const removals: Removals = new Set()
  return Object.freeze({
    ...machineSide(deps, removals),
    ...companyList(deps, removals),
    ...openAllSwitch(deps, removals),
  })
}
