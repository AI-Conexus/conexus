import { tmpdir } from 'node:os'
import { listSavedQueries, Person } from '@conexus/contracts'
import { answer, createServer } from '../../infra/http/http.ts'
import { testConfig, unreachableDatabaseUrl } from '../../testing/test-database.ts'
import { serveMember } from './door.ts'

const PERSON = Person.parse({ id: 'person-1', name: 'Ana Lima', email: 'ana@example.test' })

function neverAsked(): never {
  throw new Error('the handler never opens the door')
}

/** The Hub's API with one gated route whose handler answers without opening its door. */
export async function forgetfulHub() {
  const reached: string[] = []
  const app = await createServer(testConfig(await unreachableDatabaseUrl()), {
    webRoot: tmpdir(),
    readSession: async () => ({
      kind: 'SIGNED_IN',
      person: PERSON,
      sessionToken: 'token',
      setCookie: [],
    }),
    routes: (api) =>
      serveMember(
        api,
        { commandAs: neverAsked, readAs: neverAsked },
        listSavedQueries,
        async ({ door }) => {
          reached.push(door.who.personId)
          return answer({ queries: [] })
        },
      ),
  })
  await app.ready()
  return { app, reached }
}
