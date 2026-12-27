import type {
  CompanyId,
  ConnectionId,
  ConnectionList,
  ConnectionSlug,
  ProjectId,
} from '@conexus/contracts'
import {
  answerConnectionLink,
  completeConnectionSignIn,
  createConnectionLink,
  deleteConnectionNote,
  discoverConnectionTables,
  getConnection,
  getConnectionBySlug,
  grantProjectConnection,
  linkConnection,
  listConnections,
  listProjectConnections,
  readBridgeCommand,
  readConnectionLink,
  reconnectConnection,
  revokeProjectConnection,
  startConnectionSignIn,
  TEST_LONGEST_MS,
  testConnection,
  unlinkConnection,
} from '@conexus/contracts'
import { hubMutation, hubQuery } from '../../../platform/hub.ts'

/** The 100 s at which Cloudflare's edge cuts any answer (apps/server/src/infra/http/http.ts). */
export const EDGE_CUT_MS = 100_000
/** What the browser adds to the longest a Testar takes: the round trip and the Hub's own reads. */
const TEST_WAIT_MARGIN_MS = 10_000
export const TEST_WAIT_MS = TEST_LONGEST_MS + TEST_WAIT_MARGIN_MS

/** How often a screen rereads what ends outside this browser. */
export const REREAD_MS = 5_000

export function connectionsQuery(companyId: CompanyId) {
  return {
    ...hubQuery(listConnections, { params: { companyId } }),
    // A disconnection ends on the Hub's time: the list is read until the connection is gone.
    refetchInterval: (query: { state: { data?: ConnectionList | undefined } }) =>
      query.state.data?.connections.some((one) => one.state === 'REMOVING') ? REREAD_MS : false,
  }
}

export function connectionQuery(companyId: CompanyId, connectionId: ConnectionId) {
  return hubQuery(getConnection, { params: { companyId, connectionId } })
}

export function connectionBySlugQuery(companyId: CompanyId, slug: ConnectionSlug) {
  return hubQuery(getConnectionBySlug, { params: { companyId, slug } })
}

// Ligar and Desligar wait on Cloudflare and AWS, longer than a common write: up to the edge's cut.
export const sendLink = hubMutation(linkConnection, { deadlineMs: EDGE_CUT_MS })
export const sendDiscover = hubMutation(discoverConnectionTables)
export const sendBridgeCommand = hubMutation(readBridgeCommand)
export const sendTest = hubMutation(testConnection, { deadlineMs: TEST_WAIT_MS })
export const sendUnlink = hubMutation(unlinkConnection, { deadlineMs: EDGE_CUT_MS })
export const sendSignInStart = hubMutation(startConnectionSignIn)
export const sendSignInEnd = hubMutation(completeConnectionSignIn)
export const sendReconnect = hubMutation(reconnectConnection)

export function projectConnectionsQuery(companyId: CompanyId, projectId: ProjectId) {
  return hubQuery(listProjectConnections, { params: { companyId, projectId } })
}

export const sendGrant = hubMutation(grantProjectConnection)
export const sendRevoke = hubMutation(revokeProjectConnection)
export const sendNoteDeletion = hubMutation(deleteConnectionNote)
export const sendConnectionLink = hubMutation(createConnectionLink)

/** The page of a link by its secret, read with no session. */
export function connectionLinkQuery(secret: string) {
  return hubQuery(readConnectionLink, { params: { secret } })
}

export const sendLinkAnswer = hubMutation(answerConnectionLink)
