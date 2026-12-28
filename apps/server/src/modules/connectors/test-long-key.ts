import type { TestContext } from 'node:test'
import { CONNECTORS } from '@conexus/connectors'
import { cofre, cofreFake } from '@conexus/connectors/testing'
import { CompanyId, ConnectionId, REDIRECT_PATH } from '@conexus/contracts'
import { TEST_ORIGIN } from '../../testing/test-database.ts'
import { isOAuth } from './apps.ts'
import { completeOf, consentAt, oauthOn, startOf } from './test-connections.ts'
import { sealTokens } from './tokens.ts'

/** Empresa Teste on a Hub whose catalog adds the kit's invented system with a long-lived key, and its double. */
export function cofreOn(t: TestContext) {
  const fake = cofreFake({ redirectUri: `${TEST_ORIGIN}${REDIRECT_PATH}` })
  return oauthOn(t, { id: 'cofre', fake, tuning: { catalog: [...CONNECTORS, cofre] } })
}

export type CofreOn = Awaited<ReturnType<typeof cofreOn>>

/** Ligar on the invented system all the way; the answer the return page gets. */
export async function linkCofre(on: CofreOn) {
  const body = { connector: 'cofre', name: 'Cofre da Ana' }
  const started = await startOf(on.hub, on.ana, on.companyId, body)
  const back = await consentAt(Object(started.json()).url)
  const done = await completeOf(on.hub, on.ana, on.companyId, back.signInId, { code: back.code })
  return Object(done.json())
}

/** The connection's seal as if its long key had been kept at another time. */
export async function sealedAt(
  on: CofreOn,
  id: string,
  times: { renewAt: number; expiresAt: number },
) {
  if (!isOAuth(cofre)) throw new Error('cofre is OAuth')
  const access = on.fake.keys().long.at(-1) ?? ''
  const row = {
    id: ConnectionId.parse(id),
    companyId: CompanyId.parse(on.companyId),
    connector: cofre,
  }
  const sealed = sealTokens(on.hub.config, row, { access, ...times })
  await on.hub.test.asOwner(
    'update connectors.connection set sealed = $1, key_id = $2 where id = $3',
    [Buffer.from(sealed.blob), sealed.keyId, id],
  )
}
