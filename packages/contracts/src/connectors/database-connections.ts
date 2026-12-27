import { z } from 'zod'
import { defineOperation } from '../core/operation.ts'
import { OfConnection, READ_FAILURES } from './connectors.ts'

export const discoverConnectionTables = defineOperation({
  id: 'discoverConnectionTables',
  summary:
    "Starts a round that lists a database connection's tables (Testar and Reler as tabelas).",
  method: 'POST',
  path: '/api/companies/{companyId}/connections/{connectionId}/discover',
  write: {
    kind: 'command',
    again: 'Each call is a round; with one open it refuses.',
    outside: 'The round is written before its task is started.',
  },
  bodyLimit: 1024,
  input: { params: OfConnection },
  success: { status: 202, body: z.object({}) },
  failures: [
    ...READ_FAILURES,
    'CONNECTION_NOT_FOUND',
    'CONNECTION_REMOVING',
    'CONNECTOR_UNKNOWN',
    'COPY_RUN_OPEN',
    'COPY_LAKE_NOT_READY',
    'COPY_AWS_UNAVAILABLE',
  ],
})

export const readBridgeCommand = defineOperation({
  id: 'readBridgeCommand',
  summary:
    "The command the company's IT runs to open the bridge; read from Cloudflare, never kept.",
  method: 'GET',
  path: '/api/companies/{companyId}/connections/{connectionId}/bridge-command',
  bodyLimit: 1024,
  input: { params: OfConnection },
  success: { status: 200, body: z.object({ command: z.string() }) },
  failures: [
    ...READ_FAILURES,
    'CONNECTION_NOT_FOUND',
    'BRIDGE_UNAVAILABLE',
    'BRIDGE_NOT_APPLICABLE',
  ],
})
