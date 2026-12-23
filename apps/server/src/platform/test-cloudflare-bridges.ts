import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { createServer } from 'node:http'
import type { TestContext } from 'node:test'
import type { CloudflareBridges } from './cloudflare-bridges.ts'
import { createCloudflareBridges } from './cloudflare-bridges.ts'
import { BridgeDomain } from './config-bridges.ts'
import { CloudflareApiUrl } from './config.ts'
import type { FailureLog } from './failure.ts'
import { Secret } from './secret.ts'

/** A Cloudflare of memory (T14) behind the real adapter: what it holds, what it was asked, and the next refusals. */
export type Held = { kind: Kind; id: string; name: string; body: Record<string, unknown> }
type Kind = 'token' | 'tunnel' | 'record' | 'policy' | 'app'

const COLLECTION: Record<Kind, string> = {
  token: 'access/service_tokens',
  tunnel: 'cfd_tunnel',
  record: 'dns_records',
  policy: 'access/policies',
  app: 'access/apps',
}
const KINDS = Object.keys(COLLECTION) as Kind[]

type Call = { method: string; path: string; body: unknown }

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  const text = Buffer.concat(chunks).toString('utf8')
  return text === '' ? undefined : JSON.parse(text)
}

export async function fakeBridges(t: TestContext) {
  const held = new Map<string, Held>()
  const calls: Call[] = []
  // A refusal of the next call that matches: `POST access/apps`, `DELETE cfd_tunnel`.
  const refusals: { method: string; part: string; status: number }[] = []
  let down = false

  function reply(status: number, result: unknown) {
    const success = status < 400
    return { status, body: { success, errors: success ? [] : [{ code: status }], result } }
  }

  function answer(method: string, path: string, body: unknown) {
    const kind = KINDS.find((each) => path.includes(`/${COLLECTION[each]}`))
    if (kind === undefined) return reply(404, null)
    const rest = path.slice(path.indexOf(COLLECTION[kind]) + COLLECTION[kind].length + 1)
    const [id, sub] = rest.split('/')
    if (method === 'POST' && !id) {
      const made = randomUUID()
      const given = (body ?? {}) as Record<string, unknown>
      const name = String(given.name)
      held.set(made, { kind, id: made, name, body: given })
      const extra =
        kind === 'token' ? { client_id: `${made}.access`, client_secret: `secret-${made}` } : {}
      return reply(200, { id: made, name, ...extra })
    }
    const found = id ? held.get(id) : undefined
    if (found === undefined || found.kind !== kind) return reply(404, null)
    if (sub === 'token') return reply(200, Buffer.from(`tunnel-token-${id}`).toString('base64'))
    if (sub === 'configurations') {
      found.body = { ...found.body, ...(body as Record<string, unknown>) }
      return reply(200, {})
    }
    if (sub === 'connections') return reply(200, {})
    if (method === 'DELETE') held.delete(found.id)
    return reply(200, { id: found.id, name: found.name })
  }

  const server = createServer((request, response) => {
    void bodyOf(request).then((body) => {
      const method = request.method ?? 'GET'
      const path = request.url ?? '/'
      calls.push({ method, path, body })
      const at = refusals.findIndex((each) => each.method === method && path.includes(each.part))
      const [refusal] = at < 0 ? [] : refusals.splice(at, 1)
      const said = down
        ? reply(500, null)
        : refusal !== undefined
          ? reply(refusal.status, null)
          : answer(method, path, body)
      response.writeHead(said.status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(said.body))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('no port')

  const log: FailureLog = { error: () => undefined, info: () => undefined } as unknown as FailureLog
  const config = {
    cloudflareApiUrl: CloudflareApiUrl.parse(`http://127.0.0.1:${address.port}/client/v4`),
    bridges: {
      accountId: 'b'.repeat(32),
      zoneId: 'c'.repeat(32),
      domain: BridgeDomain.parse('conexus.fun'),
      token: new Secret('CloudflareBridgesToken', 'test-bridges-token'),
    },
  }
  const bridges = createCloudflareBridges({ config, log }) as CloudflareBridges

  return {
    bridges,
    calls,
    /** What the account holds now, by kind. */
    held: () => [...held.values()],
    of: (kind: Kind) => [...held.values()].filter((each) => each.kind === kind),
    /** A resource of another's that the Hub must never touch. */
    plant(kind: Kind, name: string): string {
      const id = randomUUID()
      held.set(id, { kind, id, name, body: {} })
      return id
    },
    refuse(method: string, part: string, status = 400) {
      refusals.push({ method, part, status })
    },
    /** Cloudflare answers 500 to everything until `up`. */
    fail() {
      down = true
    },
    up() {
      down = false
    },
  }
}
