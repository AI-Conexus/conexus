import type { Connector, DatabaseSource } from '@conexus/connector-sdk'
import { ConnectorId } from '@conexus/connector-sdk'
import { gmail } from './gmail/definition.ts'
import { googleAgenda } from './google-agenda/definition.ts'
import { hubspot } from './hubspot/definition.ts'
import { jira } from './jira/definition.ts'
import { mercadoLivre } from './mercado-livre/definition.ts'
import { postgres } from './postgres/index.ts'
import { sankhya } from './sankhya/definition.ts'

/** The catalog the Hub lists (one owner, C26). */
export const CONNECTORS: readonly Connector[] = [
  sankhya,
  mercadoLivre,
  hubspot,
  googleAgenda,
  gmail,
  jira,
]

export function connectorOf(id: string): Connector | undefined {
  const parsed = ConnectorId.safeParse(id)
  return parsed.success ? CONNECTORS.find((connector) => connector.id === parsed.data) : undefined
}

/** The database sources the Hub lists beside `CONNECTORS`: a connection's `connector_id` names one or the other. */
export const DATABASES: readonly DatabaseSource[] = [postgres]

export function databaseOf(id: string): DatabaseSource | undefined {
  const parsed = ConnectorId.safeParse(id)
  return parsed.success ? DATABASES.find((source) => source.id === parsed.data) : undefined
}

/** The source behind a connection, whichever family it is of; `family` tells the two apart. Not `sourceOf`: that name is the kit's, a table's column in its source. */
export function sourceOfConnector(id: string): Connector | DatabaseSource | undefined {
  return connectorOf(id) ?? databaseOf(id)
}

export type {
  Account,
  AccountOf,
  Answered,
  Connector,
  ConnectorId,
  ConnectorSkill,
  DatabaseSource,
  ListPaging,
  ListRead,
  Native,
  Operation,
  OperationClass,
  OperationId,
  ProviderAnswer,
  ProviderRequest,
  ReadDoor,
  Unread,
  WriteOperation,
} from '@conexus/connector-sdk'
export {
  AccountRef,
  type AppKeys,
  type AppSource,
  type Auth,
  authorizeUrl,
  type ClientCredentialsAuth,
  CONCURRENT_CALL,
  type ConnectorTables,
  type Credential,
  CredentialClass,
  childFilters,
  codeRequest,
  connectorSkill,
  continued,
  credentialsSource,
  DiscoveredTable,
  deniesAccess,
  discoverTables,
  type Grant,
  type GrantAnswered,
  Instant,
  isOk,
  LAKE_NAME_PATTERN,
  LakeTableName,
  type LocalizedText,
  type LoggedOut,
  type LoginRefused,
  lakeNameOf,
  listedOf,
  listInputNames,
  locateOf,
  loggedOutBy,
  logoutRequest,
  moldTests,
  type NeedsReauth,
  type Numbers,
  nextLinkOf,
  type OAuth2CodeAuth,
  openSession,
  type PageAsk,
  type ProviderSend,
  parseExact,
  parseJson,
  portugueseOf,
  RENEW_BEFORE_MS,
  Rows,
  readGrant,
  readTablePage,
  readToken,
  refreshRequest,
  requestOf,
  responseHeaders,
  revokeRequest,
  type Session,
  type SkillTable,
  SourceColumn,
  type SourceServed,
  SourceTable,
  sessionOf,
  sourceOf,
  sourceServed,
  startDateLimits,
  suggestedLakeName,
  TABLE_SOURCE_FAILURES,
  TableColumn,
  TableColumnType,
  type TableDeclaration,
  TableFilter,
  type TableMode,
  TableName,
  type TablePageRead,
  TablePosition,
  type TableReach,
  type TableReadFailed,
  type TableSendFailure,
  type TableSource,
  type TableSourceFailure,
  type TableStop,
  TEXT_LANGUAGES,
  type TokenSource,
  type TreatedCast,
  type TreatedColumn,
  type TreatedTable,
  type TreatedTest,
  tableCeiling,
  tableCount,
  tableFailureOf,
  tableMonths,
  tablePrefixOf,
  tokenRequest,
  toolNameOf,
  toRequest,
  treatedColumnType,
  treatedSelect,
  type WhoRead,
  whoRead,
} from '@conexus/connector-sdk'
export { SEARCH_PAGE_ROWS } from './sankhya/search.ts'
