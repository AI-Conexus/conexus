import { sql } from 'drizzle-orm'
import { bigint, check, pgPolicy, pgSchema, text, timestamp } from 'drizzle-orm/pg-core'
import { RUNTIME_LOGIN } from '../../infra/database/database.ts'

export const hub = pgSchema('hub')

export const starts = hub.table(
  'starts',
  {
    id: bigint('id', { mode: 'bigint' }).primaryKey().generatedAlwaysAsIdentity(),
    version: text('version').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'starts_version_format',
      sql`${table.version} ~ '^v[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9]+-g[0-9a-f]{7,40})?$'`,
    ),
    // The login alone records and reads the starts, outside any scope.
    pgPolicy('runtime_all', {
      for: 'all',
      to: RUNTIME_LOGIN,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
)
