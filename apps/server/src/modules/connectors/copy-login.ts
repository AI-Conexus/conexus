import type { CompanyScope } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import type { OAuthConnector } from './apps.ts'
import type { CopyRefused } from './copy-columns.ts'
import { refusedBy } from './copy-columns.ts'
import type { OpenedConnection } from './executor.ts'
import { valuesOf } from './executor.ts'
import type { Deps } from './rows.ts'
import { renewedKey } from './tokens.ts'

type Login = Readonly<{ kind: 'LOGIN'; credential: Readonly<Record<string, string>> }> | CopyRefused

/**
 * The login of a company that signed in at the provider: the Hub renews it at the round's start and
 * hands out only the access key, so the renewal key and the app's secret never leave it (0077).
 */
async function accessLogin(
  deps: Deps,
  scope: CompanyScope,
  opened: OpenedConnection,
  connector: OAuthConnector,
): Promise<Login> {
  try {
    const answered = await renewedKey(deps, scope, opened, connector)
    switch (answered.kind) {
      case 'TOKEN':
        return { kind: 'LOGIN', credential: { access: answered.token } }
      case 'AUTH_REFUSED':
        return refusedBy('COPY_SOURCE_NEEDS_REAUTH', answered.native)
      case 'REFUSED_BEFORE':
        return refusedBy('COPY_SOURCE_NEEDS_REAUTH')
      case 'APP_REFUSED':
        return refusedBy('COPY_SOURCE_REFUSED', answered.native)
      case 'UNREADABLE':
        return refusedBy('COPY_SOURCE_UNREADABLE', answered.native)
      case 'UNREACHABLE':
        return refusedBy('COPY_SOURCE_UNREACHABLE', answered.native)
      default:
        return answered satisfies never
    }
  } catch (error) {
    if (error instanceof Failure && error.code === 'CONNECTOR_NOT_CONFIGURED')
      return refusedBy('COPY_SOURCE_REFUSED')
    throw error
  }
}

/** The login a round's task gets: a pasted one's own fields, an OAuth one's access key alone. */
export async function loginOf(
  deps: Deps,
  scope: CompanyScope,
  opened: OpenedConnection,
): Promise<Login> {
  const { connector } = opened
  const { auth } = connector
  if (auth.kind === 'client_credentials')
    return { kind: 'LOGIN', credential: valuesOf(opened, auth) }
  return accessLogin(deps, scope, opened, { ...connector, auth })
}
