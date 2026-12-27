import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type pg from 'pg'
import { z } from 'zod'
import {
  DatabaseUrl,
  MASTRA_LOGIN,
  MIGRATIONS_FOLDER,
  openMastraPool,
  RUNTIME_LOGIN,
} from '../infra/database/database.ts'
import { migrate } from '../infra/database/migrate.ts'
import { mastraUrlOf, QUIET } from '../infra/database/test-mastra-database.ts'
import { createMastraStorage } from '../modules/agents/mastra/storage.ts'

const MASTRA_PG_VERSION = z
  .object({ version: z.string() })
  .parse(
    JSON.parse(
      readFileSync(createRequire(import.meta.url).resolve('@mastra/pg/package.json'), 'utf8'),
    ),
  ).version

/** `url` on another database of the same server, as another login when `login` is given. */
export function withDatabase(
  url: DatabaseUrl,
  name: string,
  login?: { user: string; password: string },
) {
  const next = new URL(url.reveal())
  next.pathname = `/${name}`
  if (login !== undefined) {
    next.username = login.user
    next.password = login.password
  }
  return DatabaseUrl.parse(next.toString())
}

/**
 * The Hub's template for a migrations folder and a `@mastra/pg` version: another name once a
 * migration's name or content, or the version whose `init` made Mastra's tables, changes.
 */
export function templateNameOf(
  folder = MIGRATIONS_FOLDER,
  mastraVersion = MASTRA_PG_VERSION,
): string {
  const hash = createHash('sha256').update(`@mastra/pg ${mastraVersion}\0`)
  for (const file of readdirSync(folder, { recursive: true, encoding: 'utf8' }).sort()) {
    const path = join(folder, file)
    if (statSync(path).isFile()) hash.update(`${file}\0`).update(readFileSync(path)).update('\0')
  }
  return `conexus_template_${hash.digest('hex').slice(0, 12)}`
}

/**
 * The Hub's database migrated once per migrations folder, and Mastra's beside it with its tables
 * made by Mastra's own `init`, for every test to clone; the caller holds the role lock. It is migrated under a provisional name and takes its own only when whole,
 * so a migration that dies halfway leaves nothing to clone; the next process drops what was left
 * and starts again.
 */
export async function hubTemplate(
  admin: pg.Client,
  serverUrl: DatabaseUrl,
  runtimePassword: string,
): Promise<string> {
  const name = templateNameOf()
  const found = await admin.query('select 1 from pg_database where datname = $1', [name])
  if (found.rowCount !== 0) return name
  const building = `${name}_building`
  await admin.query(`drop database if exists ${building}_mastra`)
  await admin.query(`drop database if exists ${building}`)
  await admin.query(`create database ${building}`)
  const login = { user: RUNTIME_LOGIN, password: runtimePassword }
  const runtimeUrl = withDatabase(serverUrl, building, login)
  const ownerUrl = withDatabase(serverUrl, building)
  await migrate({ ownerUrl, runtimeUrl, mastraUrl: mastraUrlOf(runtimeUrl) })
  const mastraPool = openMastraPool({ url: mastraUrlOf(runtimeUrl), log: QUIET })
  try {
    await createMastraStorage(mastraPool).init()
  } finally {
    await mastraPool.end()
  }
  await admin.query(`drop database if exists ${name}_mastra`)
  await admin.query(`alter database ${building}_mastra rename to ${name}_mastra`)
  await admin.query(`alter database ${name}_mastra is_template true`)
  await admin.query(`alter database ${building} rename to ${name}`)
  await admin.query(`alter database ${name} is_template true`)
  return name
}

/**
 * Mastra's database beside a clone, copied from the template with its tables, and the database
 * grants a clone does not copy, as the migration `mastra_login` and `prepareMastraDatabase` give them.
 */
export async function grantCloned(admin: pg.Client, name: string, template: string): Promise<void> {
  await admin.query(`create database ${name}_mastra template ${template}_mastra`)
  await admin.query(`revoke connect on database ${name} from public`)
  await admin.query(`grant connect on database ${name} to ${RUNTIME_LOGIN}`)
  await admin.query(`revoke connect on database ${name}_mastra from public`)
  await admin.query(`grant connect, create on database ${name}_mastra to ${MASTRA_LOGIN}`)
}
