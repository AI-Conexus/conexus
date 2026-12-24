// What a connector is checked for against its facts. Each rule is one function over one read as the
// facts describe it; a new rule is a new function in a list. It calls no provider and names none.
import type { Connector, ProviderRequest } from '@conexus/connector-sdk'
import type { Fact, Facts, Says } from './facts.ts'
import { routeFor } from './facts.ts'
import type { Read } from './requests.ts'
import { fullRequest, probeInput, requestFor } from './requests.ts'

export type Finding = {
  level: 'RED' | 'ASK' | 'ANSWERED' | 'NOT CHECKED'
  where: string
  what: string
}
type Said = Omit<Finding, 'where'>

/** A source not read again for longer than this no longer speaks for the provider. */
const FRESH_DAYS = 35

type Parameter = Extract<Says, { about: 'parameter' }>
type Sent = { name: string; in: 'query' | 'body'; value: unknown }

/** A read as its facts describe it. */
type Placed = {
  operation: Read
  route: string
  facts: Fact[]
  /** The parameters the source states for the query and the body. */
  parameters: Parameter[]
  /** The smallest request the read sends; null when it has nothing to probe with. */
  probe: ProviderRequest | null
  /** Every parameter the probe and the request with every field send. */
  sent: Sent[]
  unbuilt: string | null
  today: string
}

function red(what: string): Said {
  return { level: 'RED', what }
}

function unchecked(what: string): Said {
  return { level: 'NOT CHECKED', what }
}

function sentBy(request: ProviderRequest): Sent[] {
  const { query, body } = request
  const carried = body !== null && typeof body === 'object' ? Object.entries(body) : []
  return [
    ...Object.entries(query).map(([name, value]): Sent => ({ name, in: 'query', value })),
    ...carried.map(([name, value]): Sent => ({ name, in: 'body', value })),
  ]
}

function parametersOf(facts: Fact[]): Parameter[] {
  return facts.flatMap(({ says }) =>
    says.about === 'parameter' && (says.in === 'query' || says.in === 'body') ? [says] : [],
  )
}

function same(one: { name: string; in: string }, other: { name: string; in: string }): boolean {
  return one.name === other.name && one.in === other.in
}

type Route = { route: string } | { said: Said }

/** The route of the facts a request falls under, or why it falls under none. */
function routeOf(facts: Facts, request: ProviderRequest): Route {
  const path = decodeURIComponent(request.path)
  if (/[{}]/.test(path)) return { said: red(`a route with a part left unfilled: ${path}`) }
  const route = routeFor(facts, request.method, path)
  return route === undefined
    ? { said: red(`${request.method} ${path} is not in facts.json`) }
    : { route }
}

function place(operation: Read, facts: Facts, today: string): { read: Placed } | { said: Said } {
  const input = probeInput(operation)
  const probe = input === null ? null : requestFor(operation, input)
  const full = fullRequest(operation)
  const requests = [probe, 'request' in full ? full.request : null].filter((one) => one !== null)
  const unbuilt = 'refused' in full ? full.refused : null
  const [first] = requests
  if (first === undefined) return { said: unchecked(`no input builds its request: ${unbuilt}`) }
  const found = routeOf(facts, first)
  if ('said' in found) return found
  const all = facts.routes[found.route] ?? []
  const read = { operation, route: found.route, facts: all, parameters: parametersOf(all) }
  return { read: { ...read, probe, sent: requests.flatMap(sentBy), unbuilt, today } }
}

function everyFieldBuilds({ unbuilt }: Placed): Said[] {
  return unbuilt === null
    ? []
    : [unchecked(`optional parameters: the request with every field throws: ${unbuilt}`)]
}

function sentParametersListed({ sent, parameters, facts }: Placed): Said[] {
  // Only an OpenAPI file lists every parameter of a route.
  const complete = facts.some(({ says, by }) => says.about === 'route' && by === 'tool')
  const unlisted = sent.filter((one) => !parameters.some((known) => same(known, one)))
  return [...new Set(unlisted.map(({ name }) => name))].map((name) =>
    complete
      ? red(`sends "${name}", which the source does not list`)
      : unchecked(`the source says nothing about "${name}"`),
  )
}

function requiredParametersSent({ probe, parameters }: Placed): Said[] {
  if (probe === null) return []
  const sent = sentBy(probe)
  return parameters
    .filter((known) => known.required && !sent.some((one) => same(known, one)))
    .map(({ name }) => red(`does not send the required "${name}"`))
}

function pagingDeclared({ operation, parameters }: Placed): Said[] {
  const pages = parameters.filter((one) => one.pages).map(({ name }) => name)
  const declared = operation.list?.paging.kind ?? 'NONE'
  if (pages.length > 0 && declared === 'NONE')
    return [red(`the source pages (${pages.join(', ')}) and the read declares no paging`)]
  if (pages.length === 0 && declared !== 'NONE')
    return [unchecked(`the source shows no paging; the read declares ${declared}`)]
  return []
}

/** The requests that ask each of the largest page sizes the read declares. */
function largestPages(operation: Read): ProviderRequest[] {
  const paging: Readonly<Record<string, unknown>> = operation.list?.paging ?? {}
  // A page size is asked by the input key `limit`, or `size` with the `sizes` it takes.
  const key = paging.limit ?? paging.size
  const input = probeInput(operation)
  if (typeof key !== 'string' || input === null || typeof input !== 'object') return []
  const sizes = Array.isArray(paging.sizes) ? paging.sizes : [paging.max]
  return sizes.map((size) => requestFor(operation, { ...input, [key]: size }))
}

function overSource({ name, value }: Sent, { max, values }: Parameter): string | null {
  if (max !== undefined && Number(value) > max)
    return `sends "${name}" ${value}, over the source's maximum ${max}`
  if (values !== undefined && !values.map(String).includes(String(value)))
    return `sends "${name}" ${value}, not one of ${values.join(', ')}`
  return null
}

function pageSizesAllowed({ operation, parameters }: Placed): Said[] {
  const problems = largestPages(operation)
    .flatMap(sentBy)
    .flatMap((one) => {
      const known = parameters.find((parameter) => parameter.pages && same(parameter, one))
      return known === undefined ? [] : [overSource(one, known)]
    })
    .filter((problem) => problem !== null)
  return [...new Set(problems)].map(red)
}

function statedByTheSource({ route, facts }: Placed): Said[] {
  return facts.every(({ by }) => by === 'agent')
    ? [unchecked(`${route}: facts by the agent only; open each excerpt`)]
    : []
}

function sourceFresh({ facts, today }: Placed): Said[] {
  const [oldest] = facts.map(({ date }) => date).toSorted()
  return oldest && (Date.parse(today) - Date.parse(oldest)) / 86_400_000 > FRESH_DAYS
    ? [unchecked(`source read on ${oldest}, over ${FRESH_DAYS} days ago: run --check`)]
    : []
}

const READ_RULES: readonly ((read: Placed) => Said[])[] = [
  statedByTheSource,
  everyFieldBuilds,
  sentParametersListed,
  requiredParametersSent,
  pagingDeclared,
  pageSizesAllowed,
  sourceFresh,
]

function checkRead(operation: Read, facts: Facts, today: string): Said[] {
  try {
    const placed = place(operation, facts, today)
    return 'said' in placed ? [placed.said] : READ_RULES.flatMap((rule) => rule(placed.read))
  } catch (error) {
    return [red(`cannot build its request: ${error instanceof Error ? error.message : error}`)]
  }
}

type Table = NonNullable<Connector['tables']>['declared'][number]

/** Every default of the source that a table's read does not send: it may hide rows from the lake. */
function hiddenDefaults(
  table: Table,
  request: ProviderRequest,
  parameters: Parameter[],
  facts: Facts,
): Said[] {
  const sent = sentBy(request)
  return parameters
    .filter((known) => known.default !== undefined && !known.pages)
    .filter((known) => !sent.some((one) => same(known, one)))
    .map(({ name, default: value }) => {
      const found = facts.answers.find((one) => one.table === table.name && one.parameter === name)
      return found
        ? { level: 'ANSWERED', what: `"${name}": ${found.answer}, ${found.why}` }
        : {
            level: 'ASK',
            what: `"${name}" is not sent and the source defaults it to ${JSON.stringify(value)}`,
          }
    })
}

function checkTable(table: Table, connector: Connector, facts: Facts): Said[] {
  const { source } = table
  if (source.kind !== 'OPERATION') return [unchecked('read by the query door, no facts')]
  const operation = connector.operations.find(({ id }) => id === source.operation)
  if (operation === undefined) return [unchecked(`no read ${source.operation}`)]
  const request = requestFor(operation, source.input)
  const found = routeOf(facts, request)
  if ('said' in found) return [unchecked(`its request is not compared: ${found.said.what}`)]
  const parameters = parametersOf(facts.routes[found.route] ?? [])
  return hiddenDefaults(table, request, parameters, facts)
}

/** The addresses the connector reaches: its API and, for an OAuth login, the login's. */
function originsOf(connector: Connector): string[] {
  const { auth } = connector
  const login = auth.kind === 'oauth2_code' ? [auth.authorize.url, auth.token.origin] : []
  const urls = [connector.origin, ...login].filter((url) => url !== undefined)
  return [...new Set(urls.map((url) => new URL(url).origin))]
}

function outsideAddresses(connector: Connector, facts: Facts): Finding[] {
  const allowed = facts.origins.map((url) => new URL(url).origin)
  return originsOf(connector)
    .filter((url) => !allowed.includes(url))
    .map((url) => ({
      level: 'RED',
      where: 'connector',
      what: `${url} is not an address facts.json allows`,
    }))
}

function at(where: string, said: Said[]): Finding[] {
  return said.map((one) => ({ ...one, where }))
}

export function checkConnector(
  connector: Connector,
  facts: Facts | undefined,
  today: string,
): Finding[] {
  if (facts === undefined)
    return [{ level: 'NOT CHECKED', where: 'connector', what: 'no facts.json' }]
  const unprobed = [...(connector.writes ?? []), ...Object.values(connector.readDoor ?? {})]
  return [
    ...outsideAddresses(connector, facts),
    ...connector.operations.flatMap((one) => at(one.id, checkRead(one, facts, today))),
    ...(connector.tables?.declared ?? []).flatMap((table) =>
      at(`table ${table.name}`, checkTable(table, connector, facts)),
    ),
    ...unprobed.flatMap(({ id }) => at(id, [unchecked('not compared: no probe')])),
  ]
}
