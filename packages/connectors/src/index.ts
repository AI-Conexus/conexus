import type { Connector, DatabaseSource } from '@conexus/connector-sdk'
import { ConnectorId } from '@conexus/connector-sdk'
import { gmail } from './gmail/definition.ts'
import { googleAgenda } from './google-agenda/definition.ts'
import { googleAnalytics } from './google-analytics/definition.ts'
import { googleDrive } from './google-drive/definition.ts'
import { hubspot } from './hubspot/definition.ts'
import { mercadoLivre } from './mercado-livre/definition.ts'
import { postgres } from './postgres/index.ts'
import { sankhya } from './sankhya/definition.ts'
import { searchConsole } from './search-console/definition.ts'
import { youtube } from './youtube/definition.ts'

/** The catalog the Hub lists (one owner, C26). */
export const CONNECTORS: readonly Connector[] = [
  sankhya,
  mercadoLivre,
  hubspot,
  googleAgenda,
  gmail,
  googleDrive,
  searchConsole,
  googleAnalytics,
  youtube,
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
  AccountOf,
  Answered,
  Connector,
  ConnectorId,
  DatabaseSource,
  ListRead,
  Native,
  Operation,
  OperationId,
  ProviderAnswer,
  ProviderRequest,
  Unread,
  WriteOperation,
} from '@conexus/connector-sdk'
export {
  type AccountReach,
  AccountRef,
  type AccountTable,
  type AppKeys,
  authorizeUrl,
  type ClientCredentialsAuth,
  CONCURRENT_CALL,
  CONNECTOR_CATEGORIES,
  type ConnectorCategory,
  type Credential,
  childFilters,
  codeRequest,
  columnNamesOf,
  columnsAfterGap,
  connectorSkill,
  continued,
  copiedDeclarationOf,
  credentialsSource,
  DATABASE_DIALECTS,
  deniesAccess,
  discoverTables,
  type FoundTable,
  type Grant,
  type GrantAnswered,
  type GridCell,
  inProbeOrder,
  isAccountTable,
  isGone,
  isOk,
  isRefusedLogin,
  LAKE_NAME_PATTERN,
  LakeTableName,
  type LoggedOut,
  lakeNameOf,
  listedOf,
  listInputNames,
  locateOf,
  loggedOutBy,
  logoutRequest,
  type MarkedTable,
  moldTests,
  type NeedsReauth,
  type Numbers,
  nextLinkOf,
  type OAuth2CodeAuth,
  openSession,
  type PageAsk,
  type ProviderSend,
  pageInput,
  parseExact,
  parseJson,
  placeAfter,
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
  type SourceServed,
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
  type TableSourceFailure,
  TEXT_LANGUAGES,
  type TokenSource,
  type TreatedTable,
  type TreatedTest,
  tableCeiling,
  tableCount,
  tableFailureOf,
  tableMonths,
  tablePrefixOf,
  textOfCell,
  tokenRequest,
  toolNameOf,
  toRequest,
  treatedColumnType,
  treatedSelect,
  withAccountTables,
} from '@conexus/connector-sdk'
export { SEARCH_PAGE_ROWS } from './sankhya/search.ts'
