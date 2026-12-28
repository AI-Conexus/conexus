import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import type { AppKeys, Connector } from '@conexus/connectors'
import { CONNECTORS, connectorOf } from '@conexus/connectors'
import type { OAuthFake } from '@conexus/connectors/testing'
import {
  cofre,
  cofreFake,
  gmailFake,
  googleAgendaFake,
  hubspotFake,
  MERCADO_LIVRE_FACTS,
  mercadoLivreFake,
  sankhyaFake,
} from '@conexus/connectors/testing'

export { hubspotFake, MERCADO_LIVRE_FACTS, mercadoLivreFake }

import type { CompanyId } from '@conexus/contracts'
import { ConnectionId, REDIRECT_PATH } from '@conexus/contracts'
import { z } from 'zod'
import type { Config } from '../../infra/config/config.ts'
import { ConnectorApps } from '../../infra/config/connectors.ts'
import { parseSealKeys } from '../../infra/crypto/seal.ts'
import { memberOn, plantCompany } from '../../platform/identity/test-library.ts'
import { TEST_ORIGIN } from '../../testing/test-database.ts'
import type { Hub, Person } from '../../testing/test-hub.ts'
import {
  ANA_OWNER,
  BRUNO,
  CARLA,
  hubWithLog,
  PASSWORD,
  personOn,
  post,
} from '../../testing/test-hub.ts'
import { isOAuth } from './apps.ts'
import { sealTokens } from './tokens.ts'

/**
 * Empresa Teste on a Hub whose Sankhya is the kit's double on this machine: Ana its owner, Bruno an
 * administrator, Carla a member.
 */
export async function connectionsOn(
  t: TestContext,
  /** The origin the Hub is given for the double, when something stands in front of it. */
  through: (origin: string) => Promise<string> = async (origin) => origin,
) {
  const fake = sankhyaFake()
  const served = await fake.serve()
  t.after(() => served.close())
  const origin = await through(served.origin)
  const hub = await hubWithLog(t, (config) => ({
    ...config,
    connectorOrigins: new Map([['sankhya', origin]]),
  }))
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id)
  const bruno = await memberOn(hub, companyId, BRUNO, 'admin')
  const carla = await memberOn(hub, companyId, CARLA, 'member')
  const base = `/api/companies/${companyId}/connections`
  return { hub, fake, served, ana, bruno, carla, companyId, base }
}

/** The installation's apps file, as the configuration reads it, with the double's invented app. */
export function appsOf(id: string, app: AppKeys): Config['connectorApps'] {
  return ConnectorApps.parse(JSON.stringify({ [id]: app }))
}

type OAuthOn = {
  change?: (config: Config) => Config
  /** The origin the Hub is given for the double, when something stands in front of it. */
  through?: (origin: string) => Promise<string>
  /** The Hub's clock and catalog, when the test sets its own. */
  tuning?: Parameters<typeof hubWithLog>[2]
}

/**
 * Empresa Teste on a Hub whose `id` connector is the kit's double on this machine, sending the
 * person back to the Hub's return page, with the double's app keys: Ana its owner, Bruno an
 * administrator, Carla a member.
 */
async function oauthOn<F extends OAuthFake>(t: TestContext, a: OAuthOn & { id: string; fake: F }) {
  const { fake } = a
  const served = await fake.serve()
  t.after(() => served.close())
  const origin = a.through === undefined ? served.origin : await a.through(served.origin)
  const change = a.change ?? ((config: Config) => config)
  const hub = await hubWithLog(
    t,
    (config) =>
      change({
        ...config,
        connectorOrigins: new Map([[a.id, origin]]),
        connectorApps: appsOf(a.id, fake.app),
      }),
    a.tuning,
  )
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id)
  const bruno = await memberOn(hub, companyId, BRUNO, 'admin')
  const carla = await memberOn(hub, companyId, CARLA, 'member')
  const base = `/api/companies/${companyId}/connections`
  return { hub, fake, served, ana, bruno, carla, companyId, base }
}

/** Empresa Teste on a Hub whose catalog adds the kit's invented system with a long-lived key, and its double. */
export function cofreOn(t: TestContext) {
  const fake = cofreFake({ redirectUri: `${TEST_ORIGIN}${REDIRECT_PATH}` })
  return oauthOn(t, { id: 'cofre', fake, tuning: { catalog: [...CONNECTORS, cofre] } })
}

/** Empresa Teste on a Hub whose Mercado Livre is the kit's double. */
export function mercadoLivreOn(t: TestContext, a: OAuthOn = {}) {
  const fake = mercadoLivreFake({ redirectUri: `${TEST_ORIGIN}${REDIRECT_PATH}` })
  return oauthOn(t, { ...a, id: 'mercado-livre', fake })
}

/** Empresa Teste on a Hub whose HubSpot is the kit's double. */
export function hubspotOn(t: TestContext, a: OAuthOn = {}) {
  const fake = hubspotFake({ redirectUri: `${TEST_ORIGIN}${REDIRECT_PATH}` })
  return oauthOn(t, { ...a, id: 'hubspot', fake })
}

/** Empresa Teste on a Hub whose Agenda Google is the kit's double. */
export function googleAgendaOn(t: TestContext, a: OAuthOn = {}) {
  const fake = googleAgendaFake({ redirectUri: `${TEST_ORIGIN}${REDIRECT_PATH}` })
  return oauthOn(t, { ...a, id: 'google-agenda', fake })
}

/** Empresa Teste on a Hub whose Gmail is the kit's double. */
export function gmailOn(t: TestContext, a: OAuthOn = {}) {
  const fake = gmailFake({ redirectUri: `${TEST_ORIGIN}${REDIRECT_PATH}` })
  return oauthOn(t, { ...a, id: 'gmail', fake })
}

type Earlier = Parameters<Connector['operations'][number]['probe']>[0]

/** A kit connector's input for each read, as its `probe` declares it; a read that chains on another read's answer finds it in `earlier`, and has none without it. */
export function kitOf(id: string, earlier: Earlier = new Map()) {
  const connector = connectorOf(id)
  if (connector === undefined) throw new Error(`No kit connector ${id}`)
  const probes = new Map<string, unknown>()
  for (const operation of connector.operations) {
    const input = operation.class === 'read' ? operation.probe(earlier) : null
    if (input !== null) probes.set(operation.id, input)
  }
  return probes
}

/** The kit's Mercado Livre double on this machine, and the Hub's configuration that reaches it. */
export async function mercadoLivreServed(t: TestContext) {
  const fake = mercadoLivreFake({ redirectUri: `${TEST_ORIGIN}${REDIRECT_PATH}` })
  const served = await fake.serve()
  t.after(() => served.close())
  function change(config: Config): Config {
    return {
      ...config,
      connectorOrigins: new Map([['mercado-livre', served.origin]]),
      connectorApps: appsOf('mercado-livre', fake.app),
    }
  }
  return { fake, change }
}

export function startOf(hub: Hub, person: Person, companyId: string, body: object) {
  return post(hub, person, `/api/companies/${companyId}/connection-sign-ins`, body)
}

/** The person at the double's authorization page: where it sends them back, read. */
export async function consentAt(url: string) {
  const page = await fetch(url, { redirect: 'manual' })
  const back = new URL(page.headers.get('location') ?? '')
  const state = back.searchParams.get('state') ?? ''
  return {
    back,
    code: back.searchParams.get('code'),
    error: back.searchParams.get('error'),
    signInId: state.split('.')[1] ?? '',
    companyId: state.split('.')[0] ?? '',
  }
}

export function completeOf(
  hub: Hub,
  person: Person,
  companyId: string,
  signInId: string,
  body: object,
) {
  return post(hub, person, `/api/companies/${companyId}/connection-sign-ins/${signInId}`, body)
}

/** Ligar on Mercado Livre all the way: start, the double's page, and the return with its code. */
export async function linkMercadoLivre(
  hub: Hub,
  person: Person,
  companyId: string,
  body: object = { connector: 'mercado-livre', name: 'Loja 1' },
) {
  const started = await startOf(hub, person, companyId, body)
  const back = await consentAt(Object(started.json()).url)
  return completeOf(hub, person, companyId, back.signInId, { code: back.code })
}

/** The kit's Sankhya double, served on this machine until the test ends. */
export async function servedSankhya(t: TestContext) {
  const fake = sankhyaFake()
  const served = await fake.serve()
  t.after(() => served.close())
  return { credential: fake.credential, origin: served.origin }
}

export function linkSankhya(
  hub: Hub,
  person: Person,
  base: string,
  credential: Record<string, string>,
  key?: string,
  name = 'Matriz',
) {
  return post(hub, person, base, { connector: 'sankhya', name, credential }, key)
}

/** Testar: a POST with no body. */
export function testOf(hub: Hub, person: Person, base: string, connectionId: string) {
  return hub.app.inject({
    method: 'POST',
    url: `${base}/${connectionId}/test`,
    headers: { origin: TEST_ORIGIN, cookie: person.cookie },
  })
}

/** A Hub's configuration change: it seals and opens with this key file's lines alone. */
export function sealingWith(...lines: string[]) {
  return (config: Config): Config => ({ ...config, sealKeys: parseSealKeys(lines.join('\n')) })
}

/** Forwards a request to the connector double, without the host header and with a manual redirect; returns the answer for the caller to write, read or cut. */
export async function forward(
  origin: string,
  incoming: IncomingMessage,
  body: Buffer | undefined,
): Promise<Readonly<{ status: number; headers: Record<string, string>; body: Buffer }>> {
  const headers = Object.entries(incoming.headers).flatMap(([name, value]) =>
    typeof value === 'string' && name !== 'host' ? [[name, value] satisfies [string, string]] : [],
  )
  const answered = await fetch(`${origin}${incoming.url}`, {
    method: incoming.method,
    headers,
    redirect: 'manual',
    ...(incoming.method === 'GET' || body === undefined ? {} : { body }),
  })
  return {
    status: answered.status,
    headers: Object.fromEntries(answered.headers),
    body: Buffer.from(await answered.arrayBuffer()),
  }
}

/**
 * In front of a double: the token route answers as `mode.refresh` says, everything else passes;
 * every body the token route answers is kept in `mode.seen`, to look for its keys elsewhere.
 */
export function standIn(
  t: TestContext,
  mode: { refresh: 'pass' | 'unreadable' | 'down'; seen?: string[] },
) {
  return async (origin: string) => {
    const server = createServer(async (incoming, outgoing) => {
      const chunks: Buffer[] = []
      for await (const chunk of incoming) chunks.push(z.instanceof(Buffer).parse(chunk))
      if (incoming.url === '/oauth/token' && mode.refresh !== 'pass') {
        const [status, body] = mode.refresh === 'down' ? [503, '{}'] : [200, '{"token":"?"}']
        outgoing.writeHead(status, { 'content-type': 'application/json' }).end(body)
        return
      }
      const answered = await forward(origin, incoming, Buffer.concat(chunks))
      if (incoming.url === '/oauth/token') mode.seen?.push(answered.body.toString('utf8'))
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

/** The apps file a spawned Hub reads, readable by its owner alone (S31). */
export function appsFileOf(t: TestContext, apps: Record<string, AppKeys>): string {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-apps-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'apps.json')
  writeFileSync(path, JSON.stringify(apps), { mode: 0o600 })
  return path
}

/** Ana signed in on a spawned Hub: her calls under the company, every body kept, and Ligar on Mercado Livre. */
export async function spawnedSession(port: number, companyId: string) {
  const origin = `http://127.0.0.1:${port}`
  const json = { origin: TEST_ORIGIN, 'content-type': 'application/json' }
  const signedIn = await fetch(`${origin}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { ...json, 'cf-connecting-ip': '203.0.113.9' },
    body: JSON.stringify({ email: ANA_OWNER.email, password: PASSWORD }),
  })
  const cookie = (signedIn.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
  const bodies: string[] = []
  async function send(method: 'GET' | 'POST', path: string, body?: object) {
    const answered = await fetch(`${origin}/api/companies/${companyId}${path}`, {
      method,
      headers: body === undefined ? { origin: TEST_ORIGIN, cookie } : { ...json, cookie },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const text = await answered.text()
    bodies.push(text)
    return { status: answered.status, body: Object(text === '' ? null : JSON.parse(text)) }
  }
  async function link(body: object) {
    const started = await send('POST', '/connection-sign-ins', body)
    const back = await consentAt(started.body.url)
    const done = await send('POST', `/connection-sign-ins/${back.signInId}`, { code: back.code })
    return { ...done, code: back.code ?? '' }
  }
  return { send, link, bodies }
}

/**
 * An OAuth connection written as a link left it, for a Hub that could not make one: the keys file
 * lost the connector's app after the company had signed in.
 */
export async function plantSignedIn(
  hub: Hub,
  a: { companyId: CompanyId; connector: string; linkedBy: string },
): Promise<ConnectionId> {
  const connector = connectorOf(a.connector)
  if (connector === undefined || !isOAuth(connector)) throw new Error(`No OAuth ${a.connector}`)
  const id = ConnectionId.parse(randomUUID())
  const row = { id, companyId: a.companyId, connector }
  const tokens = { access: 'chave', refresh: 'renovacao', expiresAt: Date.now() }
  const sealed = sealTokens(hub.config, row, tokens)
  await hub.test.asOwner(
    `insert into connectors.connection (id, company_id, connector_id, name, connector_version,
       state, sealed, key_id, linked_by, linked_at, attempt_key)
     values ($1, $2, $3, 'Ligada antes', $4, 'ACTIVE', $5, $6, $7, now(), $8)`,
    [
      id,
      a.companyId,
      connector.id,
      connector.version,
      Buffer.from(sealed.blob),
      sealed.keyId,
      a.linkedBy,
      randomUUID(),
    ],
  )
  return id
}
