// An authorization at an OAuth connector: it starts in the Hub, goes to the provider and returns.
import { z } from 'zod'
import { defineOperation } from '../core/operation.ts'
import { Connection, ConnectionId, Native } from './connection-view.ts'
import { InCompany, READ_FAILURES } from './connectors.ts'

/** An OAuth authorization between its start and its return; it travels only in the provider's `state`. */
export const ConnectionSignInId = z.uuid().brand('ConnectionSignInId')
export type ConnectionSignInId = z.infer<typeof ConnectionSignInId>

const OfSignIn = InCompany.extend({ signInId: ConnectionSignInId })

export const startConnectionSignIn = defineOperation({
  id: 'startConnectionSignIn',
  summary:
    'Starts an authorization at an OAuth connector, for a new connection or to connect one again, and gives the address to open.',
  method: 'POST',
  path: '/api/companies/{companyId}/connection-sign-ins',
  write: { kind: 'command', again: 'Each start has its own secret and expires.' },
  bodyLimit: 1024,
  input: {
    params: InCompany,
    body: z.union([
      z.strictObject({ connector: z.string().max(64), name: z.string().max(240) }),
      z.strictObject({ connectionId: ConnectionId }),
    ]),
  },
  // The sign-in's id travels only in the address's `state`.
  success: { status: 201, body: z.object({ url: z.url() }) },
  failures: [
    ...READ_FAILURES,
    'CONNECTOR_UNKNOWN',
    'CONNECTOR_NOT_CONFIGURED',
    'CONNECTION_NAME_INVALID',
    'CONNECTION_NAME_TAKEN',
    'CONNECTION_NOT_FOUND',
    'CONNECTION_REMOVING',
  ],
})

/** How an authorization ended: linked, or what the provider (or the person, CANCELLED) said; `connector` names it for the screen. */
export const SignInCompleted = z.discriminatedUnion('result', [
  z.object({ result: z.literal('LINKED'), connection: Connection }),
  z.object({
    result: z.enum(['REFUSED', 'APP_REFUSED', 'UNREADABLE']),
    connector: z.string(),
    native: Native,
  }),
  z.object({ result: z.literal('UNREACHABLE'), connector: z.string(), native: Native.nullable() }),
  z.object({ result: z.literal('CANCELLED'), connector: z.string() }),
])
export type SignInCompleted = z.infer<typeof SignInCompleted>

export const completeConnectionSignIn = defineOperation({
  id: 'completeConnectionSignIn',
  summary:
    'Completes an authorization with the code the provider sent back, or ends it when the person refused or the provider sent an error back; spent once.',
  method: 'POST',
  path: '/api/companies/{companyId}/connection-sign-ins/{signInId}',
  write: {
    kind: 'command',
    outside: 'The sign-in is spent before the code is traded; a crash leaves nothing to resume.',
  },
  bodyLimit: 4096,
  input: {
    params: OfSignIn,
    body: z.union([
      z.strictObject({ code: z.string().min(1).max(2048) }),
      z.strictObject({ refused: z.literal(true) }),
      z.strictObject({
        error: z.string().min(1).max(256),
        description: z.string().max(1024).optional(),
      }),
    ]),
  },
  success: { status: 200, body: SignInCompleted },
  failures: [
    ...READ_FAILURES,
    'CONNECTION_SIGN_IN_EXPIRED',
    'CONNECTION_ACCOUNT_ELSEWHERE',
    'CONNECTION_NAME_TAKEN',
    'CONNECTION_NOT_FOUND',
    'CONNECTION_REMOVING',
    'CONNECTOR_NOT_CONFIGURED',
    'SEAL_REFUSED',
  ],
})
