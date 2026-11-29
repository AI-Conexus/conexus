import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import type { TestContext } from 'node:test'
import {
  AgentId,
  CompanyId,
  ConnectionId,
  ConversationId,
  OperationId,
  PersonId,
  ProjectId,
  Role,
  ToolCallId,
} from '@conexus/hub-api'
import { z } from 'zod'
import type { Principal } from '../access/public.ts'
import { principalFor } from '../access/public.ts'
import { createRoleOf } from '../identity/test-library.ts'
import type { WriteRequest } from './public.ts'
import { TurnKey } from './public.ts'
import { appCalls } from './test-app-calls.ts'
import { forward } from './test-connections.ts'

/** What a test changes in the request of `byAna`, `byVersion` and `byCarla`. */
type Over = Partial<{
  scope: Principal
  connectionId: ConnectionId
  operation: OperationId
  input: unknown
  threadId: ConversationId
  toolCallId: ToolCallId
  turn: TurnKey
}>

export const ORDER = {
  notaModelo: 12,
  codigoCliente: 1,
  codigoLocalEstoque: 1,
  itens: [{ codigoProduto: 11, quantidade: 2, valorUnitario: 10 }],
}
export const LANCAR = OperationId.parse('lancarPedido')

/** What the double answers to an order it took, as a write's `returned` carries it. */
export function placedAnswer(codigoPedido: number) {
  const mensagem = 'Pedido Incluído/Atualizado/Cancelado com sucesso.'
  return { status: 200, body: { codigo: 1, tipo: 'SUCESSO', mensagem, retorno: { codigoPedido } } }
}

/** What the stand-in before the double does to the order's add: `cut` forwards it and drops the answer. */
type Mode = { cut: boolean; posts: number }

/** In front of the Sankhya double, counting every POST of an order, whatever the double answers. */
function counting(t: TestContext, mode: Mode) {
  return async (origin: string) => {
    const server = createServer(async (incoming, outgoing) => {
      const chunks: Buffer[] = []
      for await (const chunk of incoming) chunks.push(z.instanceof(Buffer).parse(chunk))
      const adding = incoming.method === 'POST' && incoming.url === '/v1/vendas/pedidos'
      if (adding) mode.posts += 1
      const answered = await forward(origin, incoming, Buffer.concat(chunks))
      if (adding && mode.cut) {
        outgoing.destroy()
        return
      }
      outgoing.writeHead(answered.status, answered.headers)
      outgoing.end(answered.body)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    t.after(() => {
      server.closeAllConnections()
      server.close()
    })
    const { port } = z.object({ port: z.number() }).parse(server.address())
    return `http://127.0.0.1:${port}`
  }
}

/** The requests of Ana (owner), of a published version and of Carla, each a fresh call unless a test changes it. */
function requesters(on: Awaited<ReturnType<typeof appCalls>>, matriz: ConnectionId) {
  const companyId = CompanyId.parse(on.companyId)
  const projectId = ProjectId.parse(on.projectId)
  function scopeOf(personId: string, chosen = [matriz]): Principal {
    return principalFor({
      consumer: 'assistant',
      companyId,
      personId: PersonId.parse(personId),
      place: { kind: 'PROJECT', projectId },
      choice: { kind: 'CHOSEN', connections: chosen },
    })
  }
  const thread = ConversationId.parse(randomUUID())
  const agentId = AgentId.parse(randomUUID())
  function base(over: Over) {
    return {
      scope: scopeOf(on.ana.id),
      connectionId: matriz,
      operation: LANCAR,
      input: ORDER,
      threadId: thread,
      toolCallId: ToolCallId.parse(randomUUID()),
      turn: TurnKey.parse(randomUUID()),
      ...over,
    }
  }
  function byAna(over: Over = {}): WriteRequest {
    const speaker = {
      kind: 'PERSON',
      personId: PersonId.parse(on.ana.id),
      role: Role.parse('owner'),
    } as const
    return { ...base(over), speaker }
  }
  function byVersion(over: Over = {}): WriteRequest {
    const declared = [{ connectionId: matriz, operation: LANCAR }]
    const speaker = { kind: 'AGENT', personId: PersonId.parse(on.ana.id), declared } as const
    return { ...base(over), speaker, agentId, number: 1 }
  }
  function byCarla(over: Over = {}): WriteRequest {
    const speaker = {
      kind: 'PERSON',
      personId: PersonId.parse(on.carla.id),
      role: Role.parse('member'),
    } as const
    return { ...base({ scope: scopeOf(on.carla.id), ...over }), speaker }
  }
  return { scopeOf, byAna, byVersion, byCarla, thread, agentId }
}

/** Empresa A with the Sankhya double released to the Projeto, and a way to ask the write funnel as Ana, as a version, or as Carla in a role without the write. */
export async function writing(
  t: TestContext,
  a: {
    /** Answers the order's POST instead of the double; `real` reaches the double. */
    order?: (request: Request, real: typeof fetch) => Promise<Response>
    clock?: () => Date
  } = {},
) {
  const mode: Mode = { cut: false, posts: 0 }
  const { order } = a
  if (order !== undefined) {
    const real = globalThis.fetch
    t.mock.method(globalThis, 'fetch', (input: Request | string | URL, init?: RequestInit) => {
      if (
        !(input instanceof Request) ||
        input.method !== 'POST' ||
        !input.url.endsWith('/v1/vendas/pedidos')
      )
        return real(input, init)
      mode.posts += 1
      return order(input, real)
    })
  }
  const on = await appCalls(t, {
    through: counting(t, mode),
    ...(a.clock === undefined ? {} : { clock: a.clock }),
  })
  const matriz = ConnectionId.parse(await on.connect('Matriz'))
  assert.equal(
    (
      await createRoleOf(on.hub, on.ana, on.companyId, {
        label: 'Atendente',
        connectors: { sankhya: ['pedidos'] },
      })
    ).statusCode,
    200,
  )
  await on.hub.test.asOwner(
    "update auth.member set role = 'atendente' where company_id = $1 and user_id = $2",
    [on.companyId, on.carla.id],
  )
  const { scopeOf, byAna, byVersion, byCarla, thread, agentId } = requesters(on, matriz)
  function ask(request: WriteRequest) {
    return on.hub.connectors.assistant.write(request)
  }
  function ledger() {
    return on.hub.test.asOwner(
      'select thread_id, tool_call_id, state, answer, agent_id, version_number, person_id, approved_by, input_hash from connectors.connector_write order by created_at',
    )
  }
  function lines(message: string) {
    return on.hub.lines.filter((line) => line.message === message)
  }
  return {
    ...on,
    mode,
    matriz,
    thread,
    agentId,
    byAna,
    byVersion,
    byCarla,
    ask,
    ledger,
    lines,
    scopeOf,
  }
}
