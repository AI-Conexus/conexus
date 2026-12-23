import { z } from 'zod'
import type { Caller, CloudflareAnswer, Sent } from './cloudflare.ts'
import { CLOUDFLARE_DEADLINE_MS, refused, send } from './cloudflare.ts'
import type { BridgesConfig } from './config-bridges.ts'
import type { Config } from './config.ts'
import type { FailureLog } from './failure.ts'

/**
 * The Cloudflare resources of one connection's bridge, by their ids: what `remove` takes. Only
 * `create` and the reader of `connectors.database_reach` make one, so no caller names a resource.
 * A partly created bridge has the ids it got.
 */
export type BridgeRecord = Readonly<{
  connectionId: string
  tunnelId: string | null
  dnsRecordId: string | null
  accessAppId: string | null
  accessPolicyId: string | null
  serviceTokenId: string | null
}>

/** The machine token of one bridge; it goes into the connection's seal and nowhere else (S32). */
export type BridgeToken = Readonly<{ clientId: string; clientSecret: string }>

export type BridgeTarget = Readonly<{ host: string; port: number }>

export type Bridge = Readonly<{
  record: BridgeRecord
  hostname: string
  token: BridgeToken
}>

/** `MISMATCH`: an id points to a resource that is not this bridge's; nothing of it is deleted. */
export type BridgeRemoved = CloudflareAnswer<'REMOVED'> | Readonly<{ kind: 'MISMATCH' }>

export type CloudflareBridges = {
  hostnameOf(connectionId: string): string
  /** Creates the bridge's five resources; a failure removes what it made. */
  create(connectionId: string, target: BridgeTarget): Promise<CloudflareAnswer<Bridge>>
  /** The command the company's IT runs; it carries the tunnel's token, so it is read and never kept. */
  command(record: BridgeRecord): Promise<CloudflareAnswer<string>>
  /** Removes the bridge; one already gone is removed. */
  remove(record: BridgeRecord): Promise<BridgeRemoved>
}

const Id = z.looseObject({ id: z.string().min(1) })
const ServiceToken = z.looseObject({
  id: z.string().min(1),
  client_id: z.string().min(1),
  client_secret: z.string().min(1),
})
const Named = z.looseObject({ name: z.string(), deleted_at: z.string().nullish() })
const TunnelToken = z
  .string()
  .min(1)
  .regex(/^[A-Za-z0-9+/=_-]+$/)

const PREFIX = 'ponte-'

type Api = Caller & Readonly<{ accounts: string; records: string; domain: string }>

type Ask = Readonly<{ method: string; json?: unknown }>

function call(api: Api, url: string, ask: Ask): Promise<Sent> {
  return send(api, url, { ...ask, signal: AbortSignal.timeout(CLOUDFLARE_DEADLINE_MS) })
}

/** The result of a successful answer, by `schema`; anything else is the refusal or the silence. */
async function answered<T>(
  api: Api,
  url: string,
  ask: Ask,
  schema: z.ZodType<T>,
): Promise<CloudflareAnswer<T>> {
  const sent = await call(api, url, ask)
  if (sent.kind !== 'REPLY' || !sent.reply.success) return refused(api, sent)
  const parsed = schema.safeParse(sent.reply.result)
  if (parsed.success) return { kind: 'DONE', value: parsed.data }
  api.log.error({ reason: 'unexpected result' }, 'CLOUDFLARE_FAILED')
  return { kind: 'NO_ANSWER' }
}

function nameOf(api: Api, connectionId: string) {
  const name = `${PREFIX}${connectionId}`
  return { name, hostname: `${name}.${api.domain}` }
}

/** Refused before any call: the Hub changes no resource whose name does not begin with `ponte-`. */
function assertBridgeName(name: string): void {
  if (!name.startsWith(PREFIX)) throw new Error(`Not a bridge's name: ${name}`)
}

type Made = { -readonly [K in keyof BridgeRecord]: BridgeRecord[K] }

async function create(
  api: Api,
  connectionId: string,
  target: BridgeTarget,
): Promise<CloudflareAnswer<Bridge>> {
  const { name, hostname } = nameOf(api, connectionId)
  assertBridgeName(name)
  const made: Made = {
    connectionId,
    tunnelId: null,
    dnsRecordId: null,
    accessAppId: null,
    accessPolicyId: null,
    serviceTokenId: null,
  }
  async function undone<T extends { kind: 'REFUSED' } | { kind: 'NO_ANSWER' }>(failed: T) {
    const removed = await remove(api, made)
    if (removed.kind !== 'DONE')
      api.log.error({ connectionId, answer: removed.kind }, 'BRIDGE_LEFT')
    return failed
  }

  const token = await answered(
    api,
    `${api.accounts}/access/service_tokens`,
    { method: 'POST', json: { name } },
    ServiceToken,
  )
  if (token.kind !== 'DONE') return undone(token)
  made.serviceTokenId = token.value.id

  const tunnel = await answered(
    api,
    `${api.accounts}/cfd_tunnel`,
    { method: 'POST', json: { name, config_src: 'cloudflare' } },
    Id,
  )
  if (tunnel.kind !== 'DONE') return undone(tunnel)
  made.tunnelId = tunnel.value.id

  const config = {
    ingress: [
      { hostname, service: `tcp://${target.host}:${target.port}` },
      { service: 'http_status:404' },
    ],
  }
  const routed = await call(api, `${api.accounts}/cfd_tunnel/${made.tunnelId}/configurations`, {
    method: 'PUT',
    json: { config },
  })
  if (routed.kind !== 'REPLY' || !routed.reply.success) return undone(refused(api, routed))

  const record = await answered(
    api,
    api.records,
    {
      method: 'POST',
      json: {
        type: 'CNAME',
        name: hostname,
        content: `${made.tunnelId}.cfargotunnel.com`,
        proxied: true,
      },
    },
    Id,
  )
  if (record.kind !== 'DONE') return undone(record)
  made.dnsRecordId = record.value.id

  const policy = await answered(
    api,
    `${api.accounts}/access/policies`,
    {
      method: 'POST',
      json: {
        name,
        decision: 'non_identity',
        include: [{ service_token: { token_id: made.serviceTokenId } }],
      },
    },
    Id,
  )
  if (policy.kind !== 'DONE') return undone(policy)
  made.accessPolicyId = policy.value.id

  const app = await answered(
    api,
    `${api.accounts}/access/apps`,
    {
      method: 'POST',
      json: {
        name,
        domain: hostname,
        type: 'self_hosted',
        service_auth_401_redirect: true,
        policies: [{ id: made.accessPolicyId }],
      },
    },
    Id,
  )
  if (app.kind !== 'DONE') return undone(app)
  made.accessAppId = app.value.id

  const bridgeToken = { clientId: token.value.client_id, clientSecret: token.value.client_secret }
  return { kind: 'DONE', value: { record: made, hostname, token: bridgeToken } }
}

type Resource = Readonly<{ url: string; name: string }>

/** The bridge's resources that exist in its record, in the order they are deleted. */
function resourcesOf(api: Api, record: BridgeRecord): readonly Resource[] {
  const { name, hostname } = nameOf(api, record.connectionId)
  const all: readonly (Readonly<{ url: string; name: string }> | null)[] = [
    record.accessAppId === null
      ? null
      : { url: `${api.accounts}/access/apps/${record.accessAppId}`, name },
    record.accessPolicyId === null
      ? null
      : { url: `${api.accounts}/access/policies/${record.accessPolicyId}`, name },
    record.dnsRecordId === null
      ? null
      : { url: `${api.records}/${record.dnsRecordId}`, name: hostname },
    record.tunnelId === null
      ? null
      : { url: `${api.accounts}/cfd_tunnel/${record.tunnelId}`, name },
    record.serviceTokenId === null
      ? null
      : { url: `${api.accounts}/access/service_tokens/${record.serviceTokenId}`, name },
  ]
  return all.filter((each): each is Resource => each !== null)
}

/** What is at an id: nothing (gone), this bridge's resource, or another's. */
async function at(api: Api, resource: Resource) {
  const sent = await call(api, resource.url, { method: 'GET' })
  if (sent.kind === 'REPLY' && sent.status === 404) return { kind: 'GONE' } as const
  if (sent.kind !== 'REPLY' || !sent.reply.success) return refused(api, sent)
  const found = Named.safeParse(sent.reply.result)
  if (!found.success) return { kind: 'NO_ANSWER' } as const
  if (found.data.deleted_at) return { kind: 'GONE' } as const
  return found.data.name === resource.name
    ? ({ kind: 'OURS' } as const)
    : ({ kind: 'MISMATCH' } as const)
}

/** Every resource is checked before any is deleted: a record that names another's deletes nothing. */
async function remove(api: Api, record: BridgeRecord): Promise<BridgeRemoved> {
  const resources = resourcesOf(api, record)
  const ours: Resource[] = []
  for (const resource of resources) {
    const found = await at(api, resource)
    if (found.kind === 'GONE') continue
    if (found.kind === 'MISMATCH') {
      api.log.error({ connectionId: record.connectionId }, 'BRIDGE_RECORD_MISMATCH')
      return found
    }
    if (found.kind !== 'OURS') return found
    ours.push(resource)
  }
  for (const resource of ours) {
    // A tunnel with a connector running is not deleted; its connections are closed first.
    if (resource.url.includes('/cfd_tunnel/')) {
      const closed = await call(api, `${resource.url}/connections`, { method: 'DELETE' })
      if (closed.kind !== 'REPLY' || !closed.reply.success) return refused(api, closed)
    }
    const deleted = await call(api, resource.url, { method: 'DELETE' })
    if (deleted.kind === 'REPLY' && deleted.status === 404) continue
    if (deleted.kind !== 'REPLY' || !deleted.reply.success) return refused(api, deleted)
  }
  return { kind: 'DONE', value: 'REMOVED' }
}

async function command(api: Api, record: BridgeRecord): Promise<CloudflareAnswer<string>> {
  if (record.tunnelId === null) return { kind: 'REFUSED' }
  const url = `${api.accounts}/cfd_tunnel/${record.tunnelId}/token`
  const token = await answered(api, url, { method: 'GET' }, TunnelToken)
  return token.kind === 'DONE'
    ? { kind: 'DONE', value: `cloudflared service install ${token.value}` }
    : token
}

/**
 * The one adapter to Cloudflare's API for the database bridges (#2277): one tunnel, DNS name,
 * Access application, policy and machine token per connection, all named `ponte-<connection id>`.
 * Only it holds the bridges' token (C56, S36). Without the four variables there is none.
 */
export function createCloudflareBridges(deps: {
  config: Pick<Config, 'cloudflareApiUrl'> & { bridges?: BridgesConfig }
  log: FailureLog
}): CloudflareBridges | null {
  const { bridges, cloudflareApiUrl } = deps.config
  if (bridges === undefined) return null
  const api: Api = {
    accounts: `${cloudflareApiUrl}/accounts/${bridges.accountId}`,
    records: `${cloudflareApiUrl}/zones/${bridges.zoneId}/dns_records`,
    domain: bridges.domain,
    token: bridges.token.reveal(),
    log: deps.log,
  }
  return Object.freeze({
    hostnameOf: (connectionId: string) => nameOf(api, connectionId).hostname,
    create: (connectionId: string, target: BridgeTarget) => create(api, connectionId, target),
    command: (record: BridgeRecord) => command(api, record),
    remove: (record: BridgeRecord) => remove(api, record),
  })
}
