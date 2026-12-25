import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { jiraFake } from '@conexus/connectors/testing'
import { ConnectionId, REDIRECT_PATH } from '@conexus/hub-api'
import { TEST_ORIGIN } from '../../platform/test-database.ts'
import { completeOf, consentAt, oauthOn, startOf, testOf } from './test-connections.ts'

const JIRA = { connector: 'jira', name: 'Jira da empresa' }

/** Empresa Teste on a Hub whose Jira is the kit's double. */
function jiraOn(t: TestContext) {
  const fake = jiraFake({ redirectUri: `${TEST_ORIGIN}${REDIRECT_PATH}` })
  return oauthOn(t, { id: 'jira', fake })
}
type On = Awaited<ReturnType<typeof jiraOn>>

async function signedIn(on: On) {
  const started = await startOf(on.hub, on.ana, on.companyId, JIRA)
  const back = await consentAt(Object(started.json()).url)
  const ended = await completeOf(on.hub, on.ana, on.companyId, back.signInId, { code: back.code })
  assert.equal(ended.statusCode, 200, ended.body)
  return Object(ended.json())
}

test('ligar com uma conta de um site mostra o nome do site, e Testar diz que funciona', async (t) => {
  const on = await jiraOn(t)
  const { result, connection } = await signedIn(on)
  assert.equal(result, 'LINKED')
  assert.deepEqual(connection.account, { label: 'Site inventado 1' })
  const tested = await testOf(on.hub, on.ana, on.base, ConnectionId.parse(connection.id))
  assert.equal(Object(tested.json()).result, 'WORKING')
})

test('uma conta de dois sites não cria a ligação, e a volta diz a frase do conector', async (t) => {
  const on = await jiraOn(t)
  on.fake.switches.twoSites = true
  assert.deepEqual(await signedIn(on), {
    result: 'ACCOUNT_REFUSED',
    connector: 'jira',
    text: {
      'pt-BR': 'Esta conta abre mais de um site do Jira. Use uma conta com um site só.',
      en: 'This account opens more than one Jira site. Use an account with a single site.',
    },
  })
  assert.deepEqual(await on.hub.test.asOwner('select id from connectors.connection'), [])
})
