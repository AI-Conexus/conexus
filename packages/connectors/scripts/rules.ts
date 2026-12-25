// A connector against its facts: every read, every table and the connector itself, each under every
// rule of its kind. It calls no provider and names none.
import type { Connector, ProviderRequest } from '@conexus/connector-sdk'
import { z } from 'zod'
import type { Fact, Facts, Routed } from './facts.ts'
import { routeFor } from './facts.ts'
import type { Sent } from './parameters.ts'
import { parametersOf, sentBy } from './parameters.ts'
import { READ_RULES } from './read-rules.ts'
import type { Requests } from './request-rules.ts'
import { numberOf } from './request-rules.ts'
import type { Kit, Read, Table } from './requests.ts'
import { KIT, largestPage, pagingSent, probeOf, samplesOf, tableRequest } from './requests.ts'
import { inputSchema, listedValues } from './samples.ts'
import { TABLE_RULES } from './table-rules.ts'
import type { Judged, Verdict } from './verdict.ts'
import { all, judged, noFact, ok, red } from './verdict.ts'

type Checking = { connector: Connector; facts: Facts; today: string; kit: Kit }

/** A request beside the route of the facts it falls under, or why it falls under none. */
type Placed = { request: ProviderRequest; routed: Routed } | { astray: string }

function placed(facts: Facts, request: ProviderRequest): Placed {
  const path = decodeURIComponent(request.path)
  if (/[{}]/.test(path)) return { astray: `a route with a part left unfilled: ${path}` }
  const routed = routeFor(facts, request)
  return routed === undefined
    ? { astray: `${request.method} ${path} is not in facts.json` }
    : { request, routed }
}

function requestsOn(route: string, { facts, today }: Checking) {
  const all: readonly Fact[] = facts.routes[route] ?? []
  // Only an OpenAPI file lists every parameter of a route.
  const complete = all.some(({ says, by }) => says.about === 'route' && by === 'tool')
  return { facts: all, parameters: parametersOf(all), complete, today }
}

type Built = { from: 'PROBE' | 'TAKEN' | 'REFUSED'; request: ProviderRequest }

/** Every request the check can make a read build: its probe, and one for each invented input. */
function builtOf(kit: Kit, operation: Read): { built: Built[]; unseen: string[] } {
  const probe = probeOf(kit, operation)
  const { built, unseen } = samplesOf(kit, operation)
  const samples = built.map(({ request, taken }): Built => {
    return { from: taken ? 'TAKEN' : 'REFUSED', request }
  })
  return {
    built: probe === null ? samples : [{ from: 'PROBE', request: probe }, ...samples],
    unseen,
  }
}

type OnRoute = { from: Built['from']; hasBody: boolean; sent: Sent[] }

/** The requests of one route, by what each can prove: a value, a value it could send, or a name. */
function askedOn(requests: readonly OnRoute[], operation: Read) {
  // A number an accepted input sends, or a value the read's own schema lists, is one a caller can
  // send; any other text may be the check's own invention.
  const listed = new Set(listedValues(inputSchema(operation)))
  return {
    real: requests.filter(({ from }) => from === 'PROBE'),
    choices: requests
      .filter(({ from }) => from === 'TAKEN')
      .flatMap(({ sent }) => sent)
      .filter(({ value }) => listed.has(String(value)) || Number.isFinite(numberOf(value))),
    named: requests.flatMap(({ sent }) => sent),
  }
}

function judgedRead(operation: Read, checking: Checking): Judged[] {
  const { kit, facts } = checking
  const { built, unseen } = builtOf(kit, operation)
  const where = operation.id
  const astray = new Set<string>()
  const byRoute = new Map<string, OnRoute[]>()
  for (const { from, request } of built) {
    const place = placed(facts, request)
    if ('astray' in place) astray.add(place.astray)
    else {
      const { route, parts } = place.routed
      const one = { from, hasBody: request.body !== undefined, sent: sentBy(request, parts) }
      byRoute.set(route, [...(byRoute.get(route) ?? []), one])
    }
  }
  if (built.length === 0)
    return [{ where, rule: 'route', verdict: noFact('any request of it: no input builds one') }]
  const carried = pagingSent(kit, operation)
  const own = { operation, unseen, largest: largestPage(kit, operation), carried }
  return [
    ...[...astray].map((what) => ({ where, rule: 'route', verdict: red(what) })),
    ...[...byRoute].flatMap(([route, requests]) =>
      judged(byRoute.size === 1 ? where : `${where} at ${route}`, READ_RULES, {
        ...own,
        ...requestsOn(route, checking),
        ...askedOn(requests, operation),
      }),
    ),
  ]
}

function checkRead(operation: Read, checking: Checking): Judged[] {
  try {
    return judgedRead(operation, checking)
  } catch (error) {
    // A read the check cannot build fails the run: it is never passed over.
    if (!(error instanceof Error)) throw error
    const verdict = red(`cannot build its request: ${error.message}`)
    return [{ where: operation.id, rule: 'route', verdict }]
  }
}

async function compared(table: Table, operation: Read, checking: Checking): Promise<Judged[]> {
  const { connector, facts, kit } = checking
  const where = `table ${table.name}`
  const place = placed(facts, await tableRequest(kit, connector, table))
  if ('astray' in place) return [{ where, rule: 'route', verdict: red(place.astray) }]
  const sent = sentBy(place.request, place.routed.parts)
  const requests: Requests = {
    ...requestsOn(place.routed.route, checking),
    real: [{ sent, hasBody: place.request.body !== undefined }],
    named: sent,
    choices: [],
    carried: pagingSent(kit, operation),
  }
  return judged(where, TABLE_RULES, { ...requests, table, answers: facts.answers })
}

async function checkTable(table: Table, checking: Checking): Promise<Judged[]> {
  const { connector } = checking
  const { source } = table
  function alone(verdict: Verdict): Judged[] {
    return [{ where: `table ${table.name}`, rule: 'route', verdict }]
  }
  if (source.kind !== 'OPERATION') return alone(noFact('read by the query door, no facts'))
  const reads = [...connector.operations, ...Object.values(connector.readDoor ?? {})]
  const operation = reads.find(({ id }) => id === source.operation)
  if (operation === undefined) return alone(red(`no read ${source.operation}`))
  try {
    return await compared(table, operation, checking)
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return alone(
      error instanceof z.ZodError
        ? red(`the read refuses the table's input: ${z.prettifyError(error)}`)
        : red(`cannot build its request: ${error.message}`),
    )
  }
}

/** The addresses the connector reaches: its API and, for an OAuth login, the login's. */
function originsOf({ auth, origin, origins = {} }: Connector): string[] {
  const login = auth.kind === 'oauth2_code' ? [auth.authorize.url, auth.token.origin] : []
  const urls = [origin, ...Object.values(origins), ...login].filter((url) => url !== undefined)
  return [...new Set(urls.map((url) => new URL(url).origin))]
}

function addressesAllowed({ connector, facts }: Checking): Verdict {
  const allowed = facts.origins.map((url) => new URL(url).origin)
  return all([
    noFact("the login's own requests: only its addresses are compared"),
    ...originsOf(connector).map((url) =>
      allowed.includes(url)
        ? ok(`${url} is allowed`)
        : red(`${url} is not an address facts.json allows`),
    ),
  ])
}

/** What a connector declares and no rule compares. */
function uncompared({ writes = [], readDoor = {}, tables }: Connector): Judged[] {
  const { declared: _declared, ...engine } = tables ?? { declared: [] }
  const apart = [...writes, ...Object.values(readDoor)]
  return [
    ...apart.map(({ id }) => ({
      where: id,
      rule: 'uncompared',
      verdict: noFact('not compared: no probe'),
    })),
    ...Object.keys(engine).map((part) => ({
      where: 'tables',
      rule: 'uncompared',
      verdict: noFact(`the reads of "${part}", which only a copy calls, are not compared`),
    })),
  ]
}

export async function checkConnector(
  connector: Connector,
  facts: Facts | undefined,
  today: string,
  kit: Kit = KIT,
): Promise<Judged[]> {
  if (facts === undefined)
    return [{ where: 'connector', rule: 'facts', verdict: noFact('no facts.json') }]
  const checking = { connector, facts, today, kit }
  const tables = await Promise.all(
    (connector.tables?.declared ?? []).map((table) => checkTable(table, checking)),
  )
  return [
    { where: 'connector', rule: 'addresses', verdict: addressesAllowed(checking) },
    ...connector.operations.flatMap((operation) => checkRead(operation, checking)),
    ...tables.flat(),
    ...uncompared(connector),
  ]
}
