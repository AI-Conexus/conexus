import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { createServer } from 'node:http'
import type { TestContext } from 'node:test'
import { z } from 'zod'
import { silent } from '../../testing/test-database.ts'
import { BridgeDomain, CloudflareAccountId, CloudflareZoneId } from '../config/bridges.ts'
import { CloudflareApiUrl } from '../config/config.ts'
import { Secret } from '../crypto/secret.ts'
import { createCloudflareBridges } from './cloudflare-bridges.ts'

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
const KINDS: readonly Kind[] = ['token', 'tunnel', 'record', 'policy', 'app']
const Fields = z.record(z.string(), z.unknown())

type Call = { method: string; path: string; body: unknown }

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.from(chunk))
  const text = Buffer.concat(chunks).toString('utf8')
  return text === '' ? undefined : JSON.parse(text)
}

function reply(status: number, result: unknown) {
  const success = status < 400
  return { status, body: { success, errors: success ? [] : [{ code: status }], result } }
}

/** What the account answers to one call, over what it holds. */
function accountOf(held: Map<string, Held>) {
  return (method: string, path: string, body: unknown) => {
    const kind = KINDS.find((each) => path.includes(`/${COLLECTION[each]}`))
    if (kind === undefined) return reply(404, null)
    const rest = path.slice(path.indexOf(COLLECTION[kind]) + COLLECTION[kind].length + 1)
    const [id, sub] = rest.split('/')
    if (method === 'POST' && !id) {
      const made = randomUUID()
      const given = Fields.parse(body ?? {})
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
      found.body = { ...found.body, ...Fields.parse(body) }
      return reply(200, {})
    }
    if (sub === 'connections') return reply(200, {})
    if (method === 'DELETE') held.delete(found.id)
    return reply(200, { id: found.id, name: found.name })
  }
}

export async function fakeBridges(t: TestContext) {
  const held = new Map<string, Held>()
  const calls: Call[] = []
  const answer = accountOf(held)
  // A refusal of the next call that matches: `POST access/apps`, `DELETE cfd_tunnel`.
  const refusals: { method: string; part: string; status: number }[] = []
  let down = false
  let delayMs = 0
  const hooks: { method: string; part: string; run: () => Promise<unknown> }[] = []

  const server = createServer((request, response) => {
    void bodyOf(request).then(async (body) => {
      const method = request.method ?? 'GET'
      const path = request.url ?? '/'
      calls.push({ method, path, body })
      const hook = hooks.findIndex((each) => each.method === method && path.includes(each.part))
      if (hook >= 0) await hooks.splice(hook, 1)[0]?.run()
      const at = refusals.findIndex((each) => each.method === method && path.includes(each.part))
      const [refusal] = at < 0 ? [] : refusals.splice(at, 1)
      const said = down
        ? reply(500, null)
        : refusal !== undefined
          ? reply(refusal.status, null)
          : answer(method, path, body)
      setTimeout(() => {
        response.writeHead(said.status, { 'content-type': 'application/json' })
        response.end(JSON.stringify(said.body))
      }, delayMs)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('no port')

  const config = {
    cloudflareApiUrl: CloudflareApiUrl.parse(`http://127.0.0.1:${address.port}/client/v4`),
    bridges: {
      accountId: CloudflareAccountId.parse('b'.repeat(32)),
      zoneId: CloudflareZoneId.parse('c'.repeat(32)),
      domain: BridgeDomain.parse('conexus.fun'),
      token: new Secret('CloudflareBridgesToken', 'test-bridges-token'),
    },
  }
  const bridges = createCloudflareBridges({ config, log: silent })
  assert.ok(bridges)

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
    /** Runs `run` before the answer to the next call that matches. */
    during(method: string, part: string, run: () => Promise<unknown>) {
      hooks.push({ method, part, run })
    },
    /** Each answer from now on takes `ms`, the call already applied. */
    slow(ms: number) {
      delayMs = ms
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
