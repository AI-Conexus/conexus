import type { Server, Socket } from 'node:net'
import { connect, createServer } from 'node:net'
import { pipeline } from 'node:stream'
import pg from 'pg'
import type { Config } from './config.ts'
import type { MastraPool } from './database.ts'
import { DatabaseUrl, MASTRA_LOGIN, openMastraPool, POOL_TIMINGS } from './database.ts'

/** Mastra's database beside a test one, `<name>_mastra`, its login with the Hub login's password. */
export function mastraUrlOf(hubUrl: DatabaseUrl): DatabaseUrl {
  const url = new URL(hubUrl.reveal())
  url.pathname = `${url.pathname}_mastra`
  url.username = MASTRA_LOGIN
  return DatabaseUrl.parse(url.toString())
}

/** `url`'s login aimed at `of`'s database: Mastra's at the Hub's, or the Hub's at Mastra's. */
export function inDatabase(url: DatabaseUrl, of: DatabaseUrl): DatabaseUrl {
  const next = new URL(url.reveal())
  next.pathname = new URL(of.reveal()).pathname
  return DatabaseUrl.parse(next.toString())
}

/** What the server answers a login to `url`: `ok` once a statement ran, or the refusal's SQLSTATE. */
export async function loginAnswer(url: DatabaseUrl, statement = 'select 1'): Promise<string> {
  const client = new pg.Client({ connectionString: url.reveal() })
  try {
    await client.connect()
    await client.query(statement)
    return 'ok'
  } catch (error) {
    return error instanceof pg.DatabaseError ? (error.code ?? 'unknown') : 'unknown'
  } finally {
    await client.end().catch(() => undefined)
  }
}

/** How long a test's pool keeps an unused connection: the tests that wait for zero do not wait 10 s. */
export const TEST_IDLE_MS = 250
/** A test pool's timings: production's read deadline, a short idle time; a test of the deadline passes its own. */
export const TEST_POOL_TIMINGS = { ...POOL_TIMINGS, idleTimeoutMillis: TEST_IDLE_MS }

export const QUIET = { info: () => undefined, error: () => undefined }

/** The pool of Mastra's login a test Hub converses through, ended with the test. */
export function testMastraPool(
  t: { after: (cleanup: () => Promise<void>) => void },
  config: Config,
): MastraPool {
  const pool = openMastraPool({
    url: config.mastraDatabaseUrl,
    log: QUIET,
    timings: TEST_POOL_TIMINGS,
  })
  t.after(() => pool.end())
  return pool
}

/** A pool of Mastra's own login at `address`, the database behind a test's door (`database-down.test.ts`). */
export function mastraPoolAt(address: string): MastraPool {
  return openMastraPool({
    url: DatabaseUrl.parse(address),
    log: { info: () => undefined, error: () => undefined },
    timings: TEST_POOL_TIMINGS,
  })
}

export type Outage = 'REFUSED' | 'SILENT'

/**
 * Mastra's database behind a door of this test: shut, the port refuses (`REFUSED`) or accepts and
 * never answers (`SILENT`); opened, it reaches the database, so the Hub's end can close Mastra.
 */
export async function mastraDoor(url: { reveal(): string }, outage: Outage) {
  const target = new URL(url.reveal())
  const sockets = new Set<Socket>()
  let reaching = false
  function listening(): Promise<Server> {
    const server = createServer((socket) => {
      sockets.add(socket)
      socket.on('close', () => sockets.delete(socket))
      if (!reaching) return
      const upstream = connect(Number(target.port), target.hostname)
      pipeline(socket, upstream, socket, () => undefined)
    })
    return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)))
  }
  let port = 0
  let server = await listening()
  const address = server.address()
  port = typeof address === 'object' && address !== null ? address.port : 0
  async function shut() {
    await new Promise((resolve) => server.close(resolve))
  }
  if (outage === 'REFUSED') await shut()
  const through = new URL(url.reveal())
  through.host = `127.0.0.1:${port}`
  return {
    address: through.toString(),
    async open() {
      for (const socket of sockets) socket.destroy()
      if (outage === 'REFUSED') server = await listening()
      reaching = true
    },
    async close() {
      for (const socket of sockets) socket.destroy()
      await shut()
    },
  }
}
