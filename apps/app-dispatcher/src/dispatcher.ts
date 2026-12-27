// The dispatcher's Worker: every request to an app's host passes here first (decision 0041). Its
// entrypoints `Db` and `Connectors` are the `db` and `connectors` each app version receives
// (decision 0043).

import { WorkerEntrypoint } from 'cloudflare:workers'
import type {
  Db as AppDb,
  ConnectionsAnswer,
  ConnectorAnswer,
  DbResult,
  Statement,
} from '@conexus/app-contract'
import type { ConnectorsProps } from './connectors.ts'
import { connectorsOf } from './connectors.ts'
import type { DbProps } from './db.ts'
import { dbOf } from './db.ts'
import { serveDispatch } from './dispatch.ts'
import { hubOf } from './hub.ts'

/**
 * The stub the dispatcher hands in `props.db`, bound to one login: the app can reach no other, and
 * the key never leaves this Worker.
 */
export class Db extends WorkerEntrypoint<Env, DbProps> {
  query(text: string, values: readonly unknown[] = []): Promise<DbResult> {
    return this.db().query(text, values)
  }

  batch(statements: readonly Statement[]): ReturnType<AppDb['batch']> {
    return this.db().batch(statements)
  }

  /** The notice of a query runs past its answer, for as long as the Worker's `waitUntil` lets it (R.14). */
  private db(): AppDb {
    const { ctx } = this
    const notices = {
      hub: hubOf(this.env),
      waitUntil: (told: Promise<void>) => ctx.waitUntil(told),
    }
    return dbOf(this.env.APP_LOGIN_KEY, ctx.props, notices)
  }
}

/**
 * The stub the dispatcher hands in `props.connectors`: an entrypoint, because a plain object of
 * functions cannot cross into the app's `props` (decision 0047, result 4). It holds the app's
 * session and the click's deadline; the app holds neither.
 */
export class Connectors extends WorkerEntrypoint<Env, ConnectorsProps> {
  call(
    connector: string,
    operation: string,
    input: unknown,
    connection?: string,
  ): Promise<ConnectorAnswer> {
    return connectorsOf(hubOf(this.env), this.ctx.props).call(
      connector,
      operation,
      input,
      connection,
    )
  }

  connections(connector: string): Promise<ConnectionsAnswer> {
    return connectorsOf(hubOf(this.env), this.ctx.props).connections(connector)
  }
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return serveDispatch(request, env, {
      Db: (options) => ctx.exports.Db(options),
      Connectors: (options) => ctx.exports.Connectors(options),
    })
  },
} satisfies ExportedHandler<Env>
