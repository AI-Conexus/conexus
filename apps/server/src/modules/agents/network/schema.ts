import { NETWORK_LIMITS } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { check, foreignKey, primaryKey, text, unique, uuid } from 'drizzle-orm/pg-core'
import { COMPANY_ROW, SCOPE_ROLES } from '../../../infra/database/database.ts'
import { policy } from '../../../platform/identity/index.ts'
import { company, member, user } from '../../../platform/identity/public-schema.ts'
import { builder, instant, OWN } from '../schema.ts'

const REASON_MAX = sql.raw(String(NETWORK_LIMITS.reason))

function reasonLength(name: string, reason: AnyPgColumn) {
  return check(name, sql`char_length(${reason}) BETWEEN 1 AND ${REASON_MAX}`)
}

export const companyNetworkDomain = builder.table(
  'company_network_domain',
  {
    id: uuid('id').primaryKey(),
    companyId: text('company_id').notNull(),
    domain: text('domain').notNull(),
    reason: text('reason').notNull(),
    grantedBy: text('granted_by'),
    grantedAt: instant('granted_at').notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'company_network_domain_company_id_fkey',
      columns: [table.companyId],
      foreignColumns: [company.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'company_network_domain_granted_by_fkey',
      columns: [table.grantedBy],
      foreignColumns: [user.id],
    }).onDelete('set null'),
    unique('company_network_domain_company_id_domain_key').on(table.companyId, table.domain),
    reasonLength('company_network_domain_reason', table.reason),
    policy(SCOPE_ROLES.COMPANY, 'all', COMPANY_ROW),
  ],
)

export const companyNetworkOpen = builder.table(
  'company_network_open',
  {
    companyId: text('company_id').primaryKey(),
    openedBy: text('opened_by'),
    openedAt: instant('opened_at').notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'company_network_open_company_id_fkey',
      columns: [table.companyId],
      foreignColumns: [company.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'company_network_open_opened_by_fkey',
      columns: [table.openedBy],
      foreignColumns: [user.id],
    }).onDelete('set null'),
    policy(SCOPE_ROLES.COMPANY, 'all', COMPANY_ROW),
  ],
)

export const conversationNetworkDomain = builder.table(
  'conversation_network_domain',
  {
    // The Mastra thread's id: the thread is Mastra's own table, so no foreign key reaches it.
    conversationId: uuid('conversation_id').notNull(),
    companyId: text('company_id').notNull(),
    personId: text('person_id').notNull(),
    domain: text('domain').notNull(),
    reason: text('reason').notNull(),
    grantedAt: instant('granted_at').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.conversationId, table.domain] }),
    foreignKey({
      name: 'conversation_network_domain_member_fkey',
      columns: [table.companyId, table.personId],
      foreignColumns: [member.organizationId, member.userId],
    }).onDelete('cascade'),
    reasonLength('conversation_network_domain_reason', table.reason),
    policy(SCOPE_ROLES.COMPANY, 'all', OWN),
  ],
)
