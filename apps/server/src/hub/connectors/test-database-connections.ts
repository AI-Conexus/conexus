import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { fakeBridges } from '../../infra/cloudflare/test-cloudflare-bridges.ts'
import { parseSealKeys } from '../../infra/crypto/seal.ts'
import { memberOn, plantCompany } from '../../platform/identity/test-library.ts'
import type { Person } from '../../testing/test-hub.ts'
import {
  ANA_OWNER,
  BRUNO,
  CARLA,
  call,
  hubWithLog,
  personOn,
  post,
} from '../../testing/test-hub.ts'
import { reseal } from './reseal.ts'

export const PASSWORD_SENTINEL = 'sentinela-senha-9f3'

/** Where the names a test types resolve: nothing asks a real resolver. */
export const NAMES: Record<string, readonly string[]> = {
  'db.exemplo.test': ['93.184.216.34'],
  'interno.exemplo.test': ['10.0.0.9'],
  localhost: ['127.0.0.1'],
  'so6.exemplo.test': [],
}

export function fields(change: Record<string, string> = {}) {
  return {
    host: 'db.exemplo.test',
    port: '5432',
    database: 'vendas',
    user: 'leitor',
    password: PASSWORD_SENTINEL,
    ...change,
  }
}

/** Empresa Teste on a Hub whose Cloudflare is a double behind the real adapter and whose names resolve here. */
export async function databasesOn(
  t: TestContext,
  change?: Parameters<typeof hubWithLog>[1],
  timings?: { readDeadlineMs: number },
) {
  const cloudflare = await fakeBridges(t)
  const hub = await hubWithLog(t, change, {
    outside: () => ({ bridges: cloudflare.bridges }),
    lookup4: async (host) => NAMES[host] ?? [],
    ...(timings === undefined ? {} : { timings }),
  })
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id)
  const bruno = await memberOn(hub, companyId, BRUNO, 'admin')
  const carla = await memberOn(hub, companyId, CARLA, 'member')
  const base = `/api/companies/${companyId}/connections`

  function link(
    person: Person,
    a: {
      reach?: 'CLOUDFLARE' | 'DIRECT'
      name?: string
      key?: string
      credential?: Record<string, string>
    } = {},
  ) {
    const body = {
      connector: 'postgresql',
      name: a.name ?? 'Banco de teste',
      reach: a.reach ?? 'CLOUDFLARE',
      credential: a.credential ?? fields(a.reach === 'DIRECT' ? {} : { host: '10.0.0.5' }),
    }
    return post(hub, person, base, body, a.key ?? randomUUID())
  }

  async function linked(a: Parameters<typeof link>[1] = {}): Promise<string> {
    const made = await link(ana, a)
    assert.equal(made.statusCode, 201, made.body)
    return Object(made.json()).connection.id
  }

  function relink(person: Person, id: string, credential: Record<string, string>, reach?: string) {
    return call(hub, person, 'PUT', `${base}/${id}/credential`, { credential, reach })
  }
  function unlink(person: Person, id: string) {
    return call(hub, person, 'DELETE', `${base}/${id}`)
  }
  function commandOf(person: Person, id: string) {
    return call(hub, person, 'GET', `${base}/${id}/bridge-command`)
  }
  function rows(statement: string, values: unknown[] = []) {
    return hub.test.asOwner(statement, values)
  }

  return {
    ...{ hub, cloudflare, ana, bruno, carla, companyId, base },
    ...{ link, linked, relink, unlink, commandOf, rows },
  }
}

/** The deploy's reseal over the Hub's database, with the key file holding `lines`. */
export function resealedWith(
  hub: Awaited<ReturnType<typeof hubWithLog>>,
  lines: readonly string[],
) {
  return reseal({ database: hub.test.database, sealKeys: parseSealKeys(lines.join('\n')) })
}
