import type { TestContext } from 'node:test'
import type { Connector } from '@conexus/connectors'
import { CONNECTORS } from '@conexus/connectors'
import { googleDriveFake } from '@conexus/connectors/testing'
import { REDIRECT_PATH } from '@conexus/contracts'
import { TEST_ORIGIN } from '../../platform/test-database.ts'

/**
 * The kit's Google Drive double on this machine, and the catalog that serves its lake copy: the
 * login is EXCLUSIVE until measured (0077), so it runs as SHAREABLE, the one change to the
 * connector.
 */
export async function googleDriveServed(t: TestContext) {
  const fake = googleDriveFake({ redirectUri: `${TEST_ORIGIN}${REDIRECT_PATH}` })
  const served = await fake.serve()
  t.after(() => served.close())
  const catalog: readonly Connector[] = CONNECTORS.map((connector) =>
    connector.id === 'google-drive' && connector.auth.kind === 'oauth2_code'
      ? { ...connector, auth: { ...connector.auth, credentialClass: 'SHAREABLE' } }
      : connector,
  )
  return { fake, catalog, oauth: { id: 'google-drive', origin: served.origin, app: fake.app } }
}
