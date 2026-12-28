import type { TestContext } from 'node:test'
import { Person } from '@conexus/contracts'
import type { FastifyInstance } from 'fastify'
import { openMastraPool } from '../infra/database/database.ts'
import type { SessionReader } from '../infra/http/access.ts'
import { createServer } from '../infra/http/http.ts'
import { silent, testConfig, testWebRoot, unreachableDatabaseUrl } from './test-database.ts'

/** A Mastra pool on a port where nothing listens, ended when the test ends. */
export async function unreachableMastraPool(t: TestContext) {
  const pool = openMastraPool({ url: await unreachableDatabaseUrl(), log: silent })
  t.after(() => pool.end())
  return pool
}

const SIGNED_IN: SessionReader = async () => ({
  kind: 'SIGNED_IN',
  person: Person.parse({ id: 'person', name: 'Person', email: 'person@example.test' }),
  sessionToken: 'token',
  setCookie: [],
})

/** The server's listener and API scope (limits, headers, browser boundary), with only `routes` in it. */
export async function apiServer(
  t: TestContext,
  routes: (api: FastifyInstance) => void,
): Promise<FastifyInstance> {
  const config = testConfig(await unreachableDatabaseUrl())
  const app = await createServer(config, {
    webRoot: testWebRoot(t),
    readSession: SIGNED_IN,
    routes,
  })
  t.after(() => app.close())
  await app.ready()
  return app
}
