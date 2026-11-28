import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { subscribe } from 'node:diagnostics_channel'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { after } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { Email, PROBLEM_MEDIA_TYPE, Version } from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Config } from './config.ts'
import {
  AppsDomain,
  MailApiUrl,
  MailToken,
  PublicOrigin,
  readTestDatabase,
  SessionSecret,
} from './config.ts'
import type { Database, MastraPool } from './database.ts'
import { DatabaseUrl, openDatabase, openMastraPool, RUNTIME_LOGIN } from './database.ts'
import { migrate } from './migrate.ts'
import { parseSealKeys } from './seal.ts'
import { testAws, testAwsEnvironment } from './test-aws.ts'
import { testBuilderConfig, testGitRoot } from './test-builder-config.ts'
import { testCliProxy } from './test-cliproxy-binary.ts'
import {
  NO_CLOUDFLARE_SERVER,
  TEST_ACCOUNT,
  TEST_APP_LOGIN_KEY,
  TEST_NAMESPACE,
  testAppsConfig,
  toolsEnvironment,
} from './test-cloudflare.ts'
import type { Lifetime } from './test-database-admin.ts'
import { afterTheRest, asAdmin, connected } from './test-database-admin.ts'
import { grantCloned, hubTemplate, withDatabase } from './test-database-template.ts'
import { mastraUrlOf, TEST_IDLE_MS, TEST_POOL_TIMINGS } from './test-mastra-database.ts'
import type { ModelLists } from './test-model-lists.ts'
import { plantModelLists } from './test-model-lists.ts'
import { NO_NEON_SERVER, TEST_NEON_ORG, testNeon } from './test-neon.ts'
import type { PasswordService } from './test-password-service.ts'
import { plantPasswordService } from './test-password-service.ts'
import { freePort } from './test-port.ts'

// Roles belong to the whole server, so suites that touch them take turns on this lock.
const SERVER_ROLES_LOCK_KEY = 4_207_000_001
export const silent = { info: () => undefined, error: () => undefined }

// The codes a route may answer besides its operation's and the platform's (`failuresOf`): the
// unmatched address's NOT_FOUND, which no route registers, and the access check's SESSION_REQUIRED.
// A route that answers another code its operation does not declare says less in the contract than
// it does (#32-9), so every Hub a test builds records it, and the test file fails.
const UNDECLARED_ALLOWED = new Set(['NOT_FOUND', 'SESSION_REQUIRED'])
const Declared = z.looseObject({ failures: z.array(z.string()).default([]) })
const Answered = z.looseObject({ code: z.string() })
const undeclared: string[] = []

function isFastify(value: unknown): value is FastifyInstance {
  return typeof value === 'object' && value !== null && 'addHook' in value
}

subscribe('fastify.initialization', (message) => {
  const fastify = Reflect.get(Object(message), 'fastify')
  if (!isFastify(fastify)) return
  fastify.addHook('onSend', async (request, reply, payload) => {
    if (!String(reply.getHeader('content-type')).startsWith(PROBLEM_MEDIA_TYPE)) return
    const { code } = Answered.parse(JSON.parse(String(payload)))
    const { failures } = Declared.parse(request.routeOptions.config)
    if (!UNDECLARED_ALLOWED.has(code) && !failures.includes(code)) {
      undeclared.push(`${request.method} ${request.routeOptions.url} ${code}`)
    }
  })
})
after(() =>
  assert.deepEqual(undeclared, [], 'a route answered a code its operation does not declare'),
)

/** The undeclared answers recorded so far, which the file's end no longer refuses. */
export function takeUndeclared(): string[] {
  return undeclared.splice(0)
}

export const TEST_ORIGIN = PublicOrigin.parse('https://hub.example.test')
export const TEST_APPS_DOMAIN = AppsDomain.parse('apps.example.test')
export const CLIENT = '203.0.113.7'
export const WRITE_HEADERS = {
  origin: TEST_ORIGIN,
  'content-type': 'application/json',
  'cf-connecting-ip': CLIENT,
}
// Nothing listens on the discard port, so a Hub that sends mail without a fake server fails loudly.
const NO_MAIL_SERVER = 'http://127.0.0.1:9/email/sending/send'
const TEST_MAIL_FROM = 'convites@hub.example.test'

/** The configuration a test Hub serves with, its secrets fresh for each call; mail goes to `mailApiUrl`. */
export function testConfig(
  databaseUrl: DatabaseUrl,
  mailApiUrl = NO_MAIL_SERVER,
  neonApiUrl = NO_NEON_SERVER,
  cloudflareApiUrl = NO_CLOUDFLARE_SERVER,
): Config {
  return {
    version: Version.parse('v0.1.0'),
    port: 1,
    edgePort: 2,
    appsDomain: TEST_APPS_DOMAIN,
    logLevel: 'error',
    databaseUrl,
    mastraDatabaseUrl: mastraUrlOf(databaseUrl),
    publicOrigin: TEST_ORIGIN,
    sessionSecret: SessionSecret.parse(randomBytes(32).toString('base64url')),
    mailApiUrl: MailApiUrl.parse(mailApiUrl),
    mailFrom: Email.parse(TEST_MAIL_FROM),
    mailToken: MailToken.parse(randomBytes(16).toString('hex')),
    ...testNeon(neonApiUrl),
    ...testAppsConfig(cloudflareApiUrl),
    sealKeys: parseSealKeys(testSealKeyLine()),
    cliProxy: testCliProxy(),
    ...testBuilderConfig(databaseUrl),
    aws: testAws(),
  }
}

/** One fresh key line of the installation's seal file, as `openssl rand -base64 32` gives it. */
export function testSealKeyLine(id = 'k1'): string {
  return `${id}:${randomBytes(32).toString('base64')}`
}

export type TestDatabase = {
  passwords: PasswordService
  lists: ModelLists
  database: Database
  ownerUrl: DatabaseUrl
  runtimeUrl: DatabaseUrl
  mastraUrl: DatabaseUrl
  mastraPool: MastraPool
  container: string | undefined
  asOwner(text: string, values?: unknown[]): Promise<Record<string, unknown>[]>
}

export async function withRoleLock<T>(work: () => Promise<T>): Promise<T> {
  const client = await connected(readTestDatabase().ownerUrl)
  try {
    await client.query('begin')
    await client.query('select pg_advisory_xact_lock($1)', [SERVER_ROLES_LOCK_KEY])
    return await work()
  } finally {
    await client.query('commit')
    await client.end()
  }
}

export function runtimeUrlWithPassword(test: TestDatabase, password: string): DatabaseUrl {
  const next = new URL(test.runtimeUrl.reveal())
  next.password = password
  return DatabaseUrl.parse(next.toString())
}

export function databaseWithPassword(test: TestDatabase, password: string): Database {
  return openDatabase({ url: runtimeUrlWithPassword(test, password), log: silent })
}

/**
 * A fresh database cloned from the Hub's template; `locale: 'C'` makes one migrated from nothing,
 * whose `LC_CTYPE` knows no case outside ASCII.
 */
export async function createTestDatabase(t: Lifetime, locale?: 'C'): Promise<TestDatabase> {
  const { ownerUrl: serverUrl, runtimePassword, container } = readTestDatabase()
  const name = `conexus_test_${randomUUID().replaceAll('-', '')}`
  const ownerUrl = withDatabase(serverUrl, name)
  const runtimeUrl = withDatabase(serverUrl, name, {
    user: RUNTIME_LOGIN,
    password: runtimePassword,
  })
  const mastraUrl = mastraUrlOf(runtimeUrl)
  const pools: { end(): Promise<void> }[] = []
  afterTheRest(t, async () => {
    try {
      await Promise.all(pools.map((pool) => pool.end()))
      await asAdmin(serverUrl, async (admin) => {
        // Without FORCE: DROP DATABASE ends an autovacuum worker in the database by itself, while
        // FORCE refuses with 42501 because the owner holds no privileges of that worker (#32-15).
        await admin.query(`drop database if exists ${name}`)
        await admin.query(`drop database if exists ${name}_mastra`)
      })
    } finally {
      rmSync(testGitRoot(runtimeUrl), { recursive: true, force: true })
    }
  })
  await asAdmin(serverUrl, async (admin) => {
    if (locale) {
      await admin.query(
        `create database ${name} template template0 encoding 'UTF8' lc_collate '${locale}' lc_ctype '${locale}'`,
      )
      return
    }
    const template = await withRoleLock(() => hubTemplate(admin, serverUrl, runtimePassword))
    await admin.query(`create database ${name} template ${template}`)
    await grantCloned(admin, name, template)
  })
  const database = openDatabase({ url: runtimeUrl, log: silent, timings: TEST_POOL_TIMINGS })
  const mastraPool = openMastraPool({ url: mastraUrl, log: silent, timings: TEST_POOL_TIMINGS })
  pools.push({ end: () => database.close() }, mastraPool)
  if (locale) await withRoleLock(() => migrate({ ownerUrl, runtimeUrl, mastraUrl }))
  return {
    passwords: plantPasswordService(t),
    lists: plantModelLists(t),
    database,
    ownerUrl,
    runtimeUrl,
    mastraUrl,
    mastraPool,
    container,
    asOwner: async (text, values) => {
      const client = await connected(ownerUrl)
      try {
        return (await client.query(text, values)).rows
      } finally {
        await client.end()
      }
    },
  }
}

/**
 * Runs `text` as the owner in a transaction that stays open while `work` runs, so the locks it takes
 * are held until `work` calls `release`, or ends.
 */
export async function withOwnerLock<T>(
  test: TestDatabase,
  text: string,
  values: unknown[],
  work: (release: () => Promise<void>) => Promise<T>,
): Promise<T> {
  const client = await connected(test.ownerUrl)
  try {
    await client.query('begin')
    await client.query(text, values)
    return await work(async () => void (await client.query('commit')))
  } finally {
    await client.end()
  }
}

/**
 * Resolves once `count` sessions of this database wait on a lock, the barrier of a race test under
 * `withOwnerLock` (code C65); or once `request` has answered, so a request that never queues fails
 * on its own answer instead of here.
 */
export async function queued(test: TestDatabase, count: number, request?: Promise<unknown>) {
  let answered = false
  void request?.then(() => {
    answered = true
  })
  const waiting = `select count(distinct l.pid)::int as waiting from pg_locks l
    join pg_stat_activity a on a.pid = l.pid
    where not l.granted and a.datname = current_database()`
  const deadline = Date.now() + 5_000
  while (!answered && Object((await test.asOwner(waiting))[0]).waiting < count) {
    assert.ok(Date.now() < deadline, `${count} requests never queued on the lock`)
    await setTimeout(20)
  }
}

/**
 * Resolves once the pool holds no connection, as when nobody uses Conexus (data D27). The test pool
 * idles for `TEST_IDLE_MS`; a pool that ignores it takes production's 10 s and the wait is cut, so
 * the short idle time is proved by this call failing.
 */
export async function whenIdle(database: Database): Promise<void> {
  const pool = database.libraryOrm({}).$client
  const signal = AbortSignal.timeout(TEST_IDLE_MS + 4_000)
  while (pool.totalCount > 0) await once(pool, 'remove', { signal })
}

export async function unreachableDatabaseUrl(login = 'nobody'): Promise<DatabaseUrl> {
  return DatabaseUrl.parse(`postgres://${login}:nothing@127.0.0.1:${await freePort()}/none`)
}

export async function unreachableDatabase(t: Lifetime): Promise<Database> {
  const database = openDatabase({ url: await unreachableDatabaseUrl(), log: silent })
  t.after(() => database.close())
  return database
}

/** What a test reads as the screens' page, which the Hub answers wherever the router shows a screen. */
export const TEST_PAGE = '<!doctype html><title>Conexus</title>'

/** A folder of built screens holding only `TEST_PAGE`, for a Hub that answers the page. */
export function testWebRoot(t: Lifetime): string {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-web-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'index.html'), TEST_PAGE)
  return dir
}

function keyFile(t: TestContext, name: string, value: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-key-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, name)
  writeFileSync(path, value, { mode: 0o400 })
  return path
}

export function urlFile(t: TestContext, url: DatabaseUrl): string {
  return keyFile(t, 'database_url', url.reveal())
}

export function sessionSecretFile(t: TestContext): string {
  return keyFile(t, 'session_secret', randomBytes(32).toString('base64url'))
}

/** The environment a spawned Hub serves with, as Compose gives it; `spawnHub` adds the ports. */
export function serveEnvironment(
  t: TestContext,
  url: DatabaseUrl,
  ports?: { port: number; edgePort: number },
) {
  return {
    CONEXUS_VERSION: 'v0.1.0',
    ...(ports === undefined
      ? {}
      : { HUB_PORT: String(ports.port), HUB_EDGE_PORT: String(ports.edgePort) }),
    LOG_LEVEL: 'info',
    HUB_DATABASE_URL_FILE: urlFile(t, url),
    HUB_MASTRA_DATABASE_URL_FILE: keyFile(t, 'hub_mastra_database_url', mastraUrlOf(url).reveal()),
    HUB_PUBLIC_ORIGIN: TEST_ORIGIN,
    HUB_APPS_DOMAIN: TEST_APPS_DOMAIN,
    HUB_SESSION_SECRET_FILE: sessionSecretFile(t),
    HUB_MAIL_API_URL: NO_MAIL_SERVER,
    HUB_MAIL_FROM: TEST_MAIL_FROM,
    HUB_MAIL_TOKEN_FILE: keyFile(t, 'hub_mail_token', randomBytes(16).toString('hex')),
    HUB_NEON_API_URL: NO_NEON_SERVER,
    HUB_NEON_ORG_ID: TEST_NEON_ORG,
    HUB_NEON_API_KEY_FILE: keyFile(t, 'hub_neon_api_key', randomBytes(16).toString('hex')),
    HUB_APP_LOGIN_KEY_FILE: keyFile(t, 'hub_app_login_key', TEST_APP_LOGIN_KEY),
    HUB_CLOUDFLARE_API_URL: NO_CLOUDFLARE_SERVER,
    HUB_CLOUDFLARE_ACCOUNT_ID: TEST_ACCOUNT,
    HUB_APPS_NAMESPACE: TEST_NAMESPACE,
    HUB_CLOUDFLARE_APPS_TOKEN_FILE: keyFile(t, 'hub_apps_token', randomBytes(16).toString('hex')),
    ...toolsEnvironment((name, value) => keyFile(t, name, value)),
    HUB_SEAL_KEYS_FILE: keyFile(t, 'hub_seal_keys', testSealKeyLine()),
    HUB_GIT_ROOT: testGitRoot(url),
    HUB_GIT_COPY_BUCKET: 'conexus-test-git',
    HUB_GIT_COPY_KEY_FILE: keyFile(t, 'hub_git_copy_key', 'TESTKEYID testsecret'),
    HUB_E2B_API_KEY_FILE: keyFile(t, 'hub_e2b_api_key', randomBytes(16).toString('hex')),
    HUB_E2B_TEMPLATE: 'conexus-builder:test',
    HUB_INSTALLATION_ID: 'testinstallation0',
    ...testAwsEnvironment(t),
  }
}
