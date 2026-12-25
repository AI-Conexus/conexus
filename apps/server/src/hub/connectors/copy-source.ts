import type {
  AccountRef,
  Connector,
  Native,
  TableDeclaration,
  TableSourceFailure,
  TreatedTable,
  TreatedTest,
} from '@conexus/connectors'
import {
  LakeTableName as KitLakeTableName,
  moldTests,
  sourceOf,
  sourceServed,
  suggestedLakeName,
  TableName,
  tablePrefixOf,
  treatedSelect,
} from '@conexus/connectors'
import type {
  CompanyId,
  ConnectionId,
  ConnectorId,
  LakeUnavailable,
  LocalizedText,
  SystemMessage,
} from '@conexus/hub-api'
import { LAKE_TABLE_NAME_PATTERN, SYSTEM_CODE_MAX, SYSTEM_MESSAGE_MAX } from '@conexus/hub-api'
import { and, eq } from 'drizzle-orm'
import type { CompanyScope, ReadTx } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import type { OAuthConnector } from './apps.ts'
import type { CopyColumns } from './copy-columns.ts'
import type { CopyAsk } from './copy-dictionary.ts'
import { copiedIn, dictionaryIn, readsFor, tablesOf } from './copy-dictionary.ts'
import type { DatabaseOpened, Where } from './copy-source-database.ts'
import {
  databaseColumns,
  databaseConnection,
  openDatabase,
  scopeOf,
} from './copy-source-database.ts'
import type { ColumnDescription, CopyTable } from './copy-table.ts'
import { columnDescriptionOf } from './copy-table.ts'
import { discoveredLabels } from './discovered.ts'
import type { OpenedConnection } from './executor.ts'
import { valuesOf } from './executor.ts'
import type { Deps } from './rows.ts'
import { connectorIn } from './rows.ts'
import { connection } from './tables.ts'
import { openedIn } from './testing.ts'
import { renewedKey, sessionFor } from './tokens.ts'

/** Why a round cannot start: the source's code, and what it answered, never its body (S41). */
type CopyRefused = Readonly<{
  kind: 'FAILED'
  code: TableSourceFailure['code']
  system: SystemMessage | null
}>

/** What one round's spec needs of its connection: the opened login (S8). */
type CopyOpened =
  | CopyRefused
  | Readonly<{
      kind: 'OPENED'
      connector: ConnectorId
      account: AccountRef | null
      credential: Readonly<Record<string, string>>
      /** A database's dialect and reach, which the task needs; absent for the kit's. */
      source?: Extract<DatabaseOpened, { kind: 'OPENED' }>['source']
    }>
  | Readonly<{ kind: 'GONE' }>

/** The connection a copy is marked on: its connector, name and declared tables, or gone (or of a connector the catalog lacks). */
export type CopyConnection =
  | Readonly<{
      kind: 'FOUND'
      connector: ConnectorId
      name: string
      unavailable: LakeUnavailable | null
      tables: readonly CopyTable[]
      /** A database's tables whose name the copy cannot take; absent for the kit's. */
      uncopyable?: readonly string[]
      /** The account has tables of its own, which `tables` holds only once marked (`columns` lists them). */
      account?: true
    }>
  | Readonly<{ kind: 'GONE' }>

/** A test of the mold; a relation also names the source of the declared table it points at, which the Hub turns into a lake name. */
export type MoldTest = Readonly<{ test: TreatedTest; target: string | null }>

type TreatedTemplate = TreatedTable &
  Readonly<{
    label: LocalizedText
    columnDescription: ColumnDescription
    select(lakeName: string): string
    moldTests: readonly MoldTest[]
  }>

/** A copied table as the Hub keeps it, enough to find what its connector declares of it. */
type CopiedRef = Readonly<{ connectionId: ConnectionId; source: string }>

export type CopySource = {
  /** The name the connector declares for a copied table; null for one it no longer declares. */
  labelLookup(tx: ReadTx, companyId: CompanyId): Promise<(table: CopiedRef) => LocalizedText | null>
  treatedLookup(
    tx: ReadTx,
    companyId: CompanyId,
  ): Promise<(table: CopiedRef) => TreatedTemplate | null>
  connection(at: Where): Promise<CopyConnection>
  /** A marked table of an account, from what the copy kept of it; null for a connector with none. */
  copied(
    connector: ConnectorId,
    table: Readonly<{ source: string; label: string }>,
  ): CopyTable | null
  open(at: Where): Promise<CopyOpened>
  /** The login and reach of a database connection's round; `GONE` for one that is not a database. */
  openDatabase(at: Where): Promise<DatabaseOpened>
  columns(at: Where, ask?: CopyAsk): Promise<CopyColumns>
  /** A name is the connector's prefix and a part after it, inside the contract's pattern (T.16). */
  nameIsValid(connector: ConnectorId, name: string): boolean
  /** The kit's suggestion for a table, with the connection's name when the plain one is taken (T.16). */
  suggestedName(
    input: Readonly<{
      connector: ConnectorId
      table: CopyTable
      connectionName: string
      taken: (name: string) => boolean
    }>,
  ): string
}

/** Why the lake is not offered for a connector, or null: the one rule, read by the catalog and by the copy. */
export function unavailableFor(connector: Connector): LakeUnavailable | null {
  if (connector.auth.credentialClass === 'EXCLUSIVE') return 'EXCLUSIVE_CREDENTIAL'
  const { tables } = connector
  if ((tables?.declared ?? []).length === 0 && tables?.account === undefined) return 'NO_TABLES'
  return null
}

function nameIsValid(connector: ConnectorId, name: string): boolean {
  const prefix = tablePrefixOf(connector)
  return (
    name.startsWith(prefix) && name.length > prefix.length && LAKE_TABLE_NAME_PATTERN.test(name)
  )
}

/** What the connector of each of the company's connections declares of a copied table. */
async function declarationsIn(deps: Deps, tx: ReadTx, companyId: CompanyId) {
  const rows = await tx
    .select({ id: connection.id, connector: connection.connectorId })
    .from(connection)
    .where(eq(connection.companyId, companyId))
  const connectors = new Map(rows.map((row) => [row.id, row.connector]))
  return ({ connectionId, source }: CopiedRef) => {
    const id = connectors.get(connectionId)
    const declared = id === undefined ? [] : (connectorIn(deps, id)?.tables?.declared ?? [])
    return { declared, found: declared.find((each) => sourceOf(each) === source) }
  }
}

async function treatedLookupIn(
  deps: Deps,
  tx: ReadTx,
  companyId: CompanyId,
): ReturnType<CopySource['treatedLookup']> {
  const declarationOf = await declarationsIn(deps, tx, companyId)
  return (table) => {
    const { declared, found } = declarationOf(table)
    const treated = found?.treated
    if (found === undefined || treated === undefined) return null
    function targetOf(name: string) {
      const target = declared.find((each) => each.name === name)
      return target === undefined ? null : sourceOf(target)
    }
    return {
      ...treated,
      label: found.label,
      columnDescription: columnDescriptionOf(found),
      select: (lakeName) => treatedSelect(KitLakeTableName.parse(lakeName), treated),
      moldTests: moldTests(found).map((test) => ({
        test,
        target: test.kind === 'RELATIONSHIP' ? targetOf(test.to.table) : null,
      })),
    }
  }
}

async function labelLookupIn(deps: Deps, tx: ReadTx, companyId: CompanyId) {
  const declarationOf = await declarationsIn(deps, tx, companyId)
  const discovered = await discoveredLabels(tx, companyId)
  return (table: CopiedRef) => declarationOf(table).found?.label ?? discovered(table)
}

/** A connection of a connector of the kit, as the copy marks it. */
async function kitConnection(deps: Deps, at: Where): Promise<CopyConnection> {
  const [row] = await deps.database.read(scopeOf(at), (tx) =>
    tx
      .select({ connector: connection.connectorId, name: connection.name })
      .from(connection)
      .where(and(eq(connection.id, at.connectionId), eq(connection.companyId, at.companyId))),
  )
  const connector = row === undefined ? undefined : connectorIn(deps, row.connector)
  if (row === undefined || connector === undefined) return { kind: 'GONE' }
  return {
    kind: 'FOUND',
    connector: connector.id,
    name: row.name,
    unavailable: unavailableFor(connector),
    tables: tablesOf(connector.tables?.declared ?? []),
    ...(connector.tables?.account === undefined ? {} : { account: true }),
  }
}

function refusedBy(code: TableSourceFailure['code'], native?: Native | null): CopyRefused {
  const system =
    native === undefined || native === null
      ? null
      : {
          status: native.status,
          code: native.code?.slice(0, SYSTEM_CODE_MAX) ?? null,
          message: native.message?.slice(0, SYSTEM_MESSAGE_MAX) ?? null,
        }
  return { kind: 'FAILED', code, system }
}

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
async function loginOf(deps: Deps, scope: CompanyScope, opened: OpenedConnection): Promise<Login> {
  const { connector } = opened
  const { auth } = connector
  if (auth.kind === 'client_credentials')
    return { kind: 'LOGIN', credential: valuesOf(opened, auth) }
  return accessLogin(deps, scope, opened, { ...connector, auth })
}

/**
 * The connection as the lake copy reads it (decision 0056: this subject alone opens a seal and
 * imports the kit), in a company scope with no person. The dictionary is the kit's one discovery
 * (`discoverTables`), on the connection's one session, as a live read is.
 */
export function createCopySource(deps: Deps): CopySource {
  async function opened(at: Where): Promise<OpenedConnection | null> {
    try {
      return await deps.database.read(scopeOf(at), (tx) => openedIn(deps, tx, at))
    } catch (error) {
      if (error instanceof Failure && error.code === 'CONNECTION_NOT_FOUND') return null
      throw error
    }
  }
  return {
    labelLookup: (tx, companyId) => labelLookupIn(deps, tx, companyId),
    treatedLookup: (tx, companyId) => treatedLookupIn(deps, tx, companyId),
    async connection(at) {
      return (await databaseConnection(deps, at)) ?? kitConnection(deps, at)
    },
    nameIsValid,
    copied: (connector, table) => copiedIn(connectorIn(deps, connector), table),
    suggestedName: ({ connector, table, connectionName, taken }) =>
      suggestedLakeName({
        connector,
        table: TableName.parse(table.name),
        connectionName,
        taken,
        path: table.path,
      }),
    async open(at) {
      // A database first: it has no connector of the kit to open.
      const database = await openDatabase(deps, at)
      if (database.kind === 'OPENED') return { ...database, account: null }
      const found = await opened(at)
      if (found === null) return { kind: 'GONE' }
      const { connector } = found
      const login = await loginOf(deps, scopeOf(at), found)
      if (login.kind !== 'LOGIN') return login
      return {
        kind: 'OPENED',
        connector: connector.id,
        account: found.accountRef,
        credential: login.credential,
      }
    },
    openDatabase: (at) => openDatabase(deps, at),
    async columns(at, ask) {
      const database = await databaseColumns(deps, at)
      if (database !== null) return database
      const found = await opened(at)
      if (found === null) return { kind: 'UNAVAILABLE' }
      const { connector } = found
      const tables = connector.tables
      if (tables === undefined) return { kind: 'READ', columns: new Map(), missing: new Set() }
      const calls = readsFor(tables)
      const done = await deps.limits.inTurn(found.id, deps.callDeadlineMs, async () => {
        const reach = {
          connector,
          session: sessionFor(deps, scopeOf(at), found),
          send: deps.executor.tableSend(found),
          account: { ref: found.accountRef },
          signal: AbortSignal.timeout(deps.callDeadlineMs * calls),
        }
        const served = await sourceServed(reach)
        if (served.kind === 'NOT_SERVED') return { columns: served }
        return { columns: await dictionaryIn(reach, tables, ask) }
      })
      if ('kind' in done) return { kind: 'UNAVAILABLE' }
      return done.columns
    },
  }
}
