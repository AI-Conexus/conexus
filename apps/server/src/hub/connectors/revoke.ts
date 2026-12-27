import type { AppKeys, Connector, Native } from '@conexus/connectors'
import type { Revocation } from '@conexus/contracts'
import { memberScope } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import type { OAuthConnector } from './apps.ts'
import { appKeysOf, isOAuth } from './apps.ts'
import type { OpenedConnection } from './executor.ts'
import { bearerOf } from './executor.ts'
import type { Deps, OfConnection } from './rows.ts'
import { connectorIn, ofCompany, whoOf } from './rows.ts'
import { connection } from './tables.ts'
import { opened } from './testing.ts'
import { sessionFor, statusOf } from './tokens.ts'

/** Where the grant stands at the provider after Desligar's try; each but REVOKED is also a named log line. */
export async function revoked(deps: Deps, input: OfConnection): Promise<Revocation> {
  const [row] = await deps.database.read(memberScope(whoOf(input)), (tx) =>
    tx
      .select({ connector: connection.connectorId })
      .from(connection)
      .where(ofCompany(input, input.connectionId)),
  )
  const declared = row === undefined ? undefined : connectorIn(deps, row.connector)
  if (declared === undefined || !isOAuth(declared) || declared.auth.revoke === undefined)
    return 'NONE'
  const where = whereOf(input, declared)
  let open: OpenedConnection
  let app: AppKeys
  try {
    app = appKeysOf(deps.apps, declared)
    open = await opened(deps, input)
  } catch (error) {
    if (error instanceof Failure && NOT_SENDABLE.has(error.code)) {
      deps.log.error(where, 'CONNECTION_REVOKE_NOT_SENT')
      return 'NOT_SENT'
    }
    if (error instanceof Failure && error.code === 'CONNECTION_NOT_FOUND') return 'NONE'
    throw error
  }
  const answered = await revokeWithToken(deps, input, { open, declared, app })
  switch (answered.kind) {
    case 'NO_TOKEN':
      deps.log.error({ ...where, ...statusOf(answered.native) }, 'CONNECTION_REVOKE_NOT_SENT')
      return 'NOT_SENT'
    case 'NONE':
      return 'NONE'
    case 'REVOKED':
      deps.log.info(where, 'CONNECTION_REVOKED')
      return 'REVOKED'
    case 'REFUSED':
      deps.log.error({ ...where, ...statusOf(answered.native) }, 'CONNECTION_REVOKE_REFUSED')
      return 'REFUSED'
    case 'UNREACHABLE':
      deps.log.info(where, 'CONNECTION_REVOKE_UNANSWERED')
      return 'UNREACHABLE'
    default:
      return answered satisfies never
  }
}

/** The failures after which Desligar cannot send the revoke but still removes the connection. */
const NOT_SENDABLE: ReadonlySet<string> = new Set(['SEAL_REFUSED', 'CONNECTOR_NOT_CONFIGURED'])

type Revoke = Awaited<ReturnType<Deps['executor']['revoke']>>
type Sent = NonNullable<Revoke> | { kind: 'NONE' } | { kind: 'NO_TOKEN'; native: Native }

async function revokeWithToken(
  deps: Deps,
  input: OfConnection,
  a: { open: OpenedConnection; declared: OAuthConnector; app: AppKeys },
): Promise<Sent> {
  const answered = await sessionFor(deps, memberScope(whoOf(input)), a.open).call<Revoke>(
    async (token) => {
      const sent = await deps.executor.revoke(
        a.open,
        a.declared,
        bearerOf(token),
        a.app,
        deps.callDeadlineMs,
      )
      return sent?.kind === 'REFUSED' && sent.native.status === 401
        ? { kind: 'TOKEN_EXPIRED' as const, native: sent.native }
        : sent
    },
    AbortSignal.timeout(deps.callDeadlineMs),
  )
  if (answered === null) return { kind: 'NONE' }
  switch (answered.kind) {
    case 'REVOKED':
    case 'REFUSED':
    case 'UNREACHABLE':
      return answered
    case 'TOKEN_EXPIRED':
    case 'NEEDS_REAUTH':
      return { kind: 'REFUSED', native: answered.native }
    case 'AUTH_REFUSED':
    case 'UNREADABLE':
    case 'APP_REFUSED':
      return { kind: 'NO_TOKEN', native: answered.native }
    default:
      return answered satisfies never
  }
}

function whereOf(input: OfConnection, connector: Connector) {
  return { connectionId: input.connectionId, connector: connector.id }
}
