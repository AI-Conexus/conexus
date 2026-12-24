// What a connector is checked for against its facts. Each rule is one function over one read as the
// facts describe it; a new rule is a new function in a list. It calls no provider and names none.
import type { Connector, ProviderRequest } from '@conexus/connector-sdk'
import type { Fact, Facts } from './facts.ts'
import { routeOf } from './facts.ts'
import type { Finding, Said } from './finding.ts'
import { at, red, unchecked } from './finding.ts'
import type { Known, Sent } from './parameters.ts'
import { parametersOf, same, sentBy } from './parameters.ts'
import type { Kit, Largest, Read } from './requests.ts'
import { KIT, largestPage, pagingSent, requestsOf } from './requests.ts'
import { checkTables } from './table-rules.ts'

/** A source not read again for longer than this no longer speaks for the provider. */
const FRESH_DAYS = 35

/** A read as its facts describe it. */
type Placed = {
  operation: Read
  route: string
  facts: Fact[]
  parameters: Known[]
  /** The smallest request the read sends; null when it has nothing to probe with. */
  probe: ProviderRequest | null
  /** Every parameter the probe and the request with every field send. */
  sent: Sent[]
  /** Its largest page, when it declares a page size. */
  largest: Largest | null
  /** The parameters that carry its paging. */
  carried: Sent[]
  unbuilt: boolean
  today: string
}

type Placing = { operation: Read; facts: Facts; today: string; kit: Kit }

function place({ operation, facts, today, kit }: Placing): { read: Placed } | { said: Said } {
  const { probe, built, unbuilt } = requestsOf(kit, operation)
  const [first] = built
  if (first === undefined) return { said: unchecked('no input builds its request') }
  const found = routeOf(facts, first)
  if ('said' in found) return found
  const all = facts.routes[found.route] ?? []
  const requests = { probe, largest: largestPage(kit, operation), sent: built.flatMap(sentBy) }
  const read = { operation, route: found.route, facts: all, parameters: parametersOf(all) }
  return { read: { ...read, ...requests, carried: pagingSent(kit, operation), unbuilt, today } }
}

function everyFieldBuilds({ unbuilt }: Placed): Said[] {
  return unbuilt
    ? [unchecked('optional parameters: the request with every field is refused')]
    : []
}

function somethingToProbe({ probe }: Placed): Said[] {
  return probe === null
    ? [unchecked('nothing to probe: required parameters and page size not compared')]
    : []
}

function sentParametersListed({ sent, parameters, facts }: Placed): Said[] {
  // Only an OpenAPI file lists every parameter of a route.
  const complete = facts.some(({ says, by }) => says.about === 'route' && by === 'tool')
  const names = new Map(sent.map((one) => [one.name, one]))
  return [...names.values()].flatMap((one) => {
    const known = parameters.find((parameter) => same(parameter, one))
    if (known === undefined)
      return complete
        ? [red(`sends "${one.name}", which the source does not list`)]
        : [unchecked(`the source says nothing about "${one.name}"`)]
    return complete && !known.listed
      ? [unchecked(`"${one.name}" is stated by the agent only: "${known.excerpt}"`)]
      : []
  })
}

/** What a required parameter left out of the probe is: red, or what the check cannot see. */
function missing(known: Known, probe: ProviderRequest): Said[] {
  // A header may be the executor's (`Authorization`), so its absence here proves nothing.
  if (known.in === 'header') {
    const headers = Object.keys(probe.headers ?? {}).map((name) => name.toLowerCase())
    return headers.includes(known.name.toLowerCase())
      ? []
      : [unchecked(`the required header "${known.name}" is not compared`)]
  }
  // A part of the path is filled in the route itself.
  if (known.in === 'path' || sentBy(probe).some((one) => same(known, one))) return []
  return [red(`does not send the required "${known.name}"`)]
}

function requiredParametersSent({ probe, parameters }: Placed): Said[] {
  if (probe === null) return []
  return parameters.filter((known) => known.required).flatMap((known) => missing(known, probe))
}

function pages(known: Known, carried: Sent[]): boolean {
  return known.pages || carried.some((one) => same(known, one))
}

function pagingDeclared({ operation, parameters, carried }: Placed): Said[] {
  const paged = parameters.filter((known) => pages(known, carried)).map(({ name }) => name)
  const declared = operation.list?.paging.kind ?? 'NONE'
  if (paged.length > 0 && declared === 'NONE')
    return [red(`the source pages (${paged.join(', ')}) and the read declares no paging`)]
  if (paged.length === 0 && declared !== 'NONE')
    return [unchecked(`the source shows no paging; the read declares ${declared}`)]
  return []
}

function agentCorrections({ parameters }: Placed): Said[] {
  return parameters
    .filter((known) => known.corrected)
    .map(({ name, excerpt }) =>
      unchecked(`whether "${name}" pages is the agent's word: "${excerpt}"`),
    )
}

function overSource({ name, value }: Sent, { max, values }: Known): string | null {
  if (max !== undefined && Number(value) > max)
    return `sends "${name}" ${value}, over the source's maximum ${max}`
  if (values !== undefined && !values.map(String).includes(String(value)))
    return `sends "${name}" ${value}, not one of ${values.join(', ')}`
  return null
}

function pageSizesAllowed({ largest, parameters, carried }: Placed): Said[] {
  if (largest === null) return []
  if (largest.request === null)
    return [red(`declares pages of ${largest.max}, which its own input refuses`)]
  return sentBy(largest.request).flatMap((one) => {
    const known = parameters.find((parameter) => same(parameter, one))
    const problem = known && pages(known, carried) ? overSource(one, known) : null
    return problem === null ? [] : [red(problem)]
  })
}

/** The answer is read by the connector's own code, which no fact is compared with. */
function answerNotCompared({ facts }: Placed): Said[] {
  const said = facts.map(({ says }) => says)
  const rows = said.flatMap((one) =>
    one.about === 'rows' ? [one.field === '' ? 'the list itself' : `"${one.field}"`] : [],
  )
  const totals = said.flatMap((one) => (one.about === 'total' ? [`"${one.field}"`] : []))
  const errors = said.flatMap((one) => (one.about === 'error' ? [one.status] : []))
  const parts = [
    rows.length === 0 ? '' : `rows ${rows.join(' and ')}`,
    totals.length === 0 ? '' : `total ${totals.join(' and ')}`,
    errors.length === 0 ? '' : `errors ${errors.join(' and ')}`,
  ].filter((part) => part !== '')
  return parts.length === 0 ? [] : [unchecked(`the answer is not compared: ${parts.join(', ')}`)]
}

function statedByTheSource({ route, facts }: Placed): Said[] {
  return facts.every(({ by }) => by === 'agent')
    ? [unchecked(`${route}: facts by the agent only; open each excerpt`)]
    : []
}

function sourceFresh({ facts, today }: Placed): Said[] {
  const [oldest] = facts.map(({ date }) => date).toSorted()
  return oldest && (Date.parse(today) - Date.parse(oldest)) / 86_400_000 > FRESH_DAYS
    ? [
        unchecked(
          `source read on ${oldest}, over ${FRESH_DAYS} days ago: read it again with connector-source`,
        ),
      ]
    : []
}

const READ_RULES: readonly ((read: Placed) => Said[])[] = [
  statedByTheSource,
  everyFieldBuilds,
  somethingToProbe,
  sentParametersListed,
  requiredParametersSent,
  pagingDeclared,
  agentCorrections,
  pageSizesAllowed,
  answerNotCompared,
  sourceFresh,
]

function checkRead(placing: Placing): Said[] {
  try {
    const placed = place(placing)
    return 'said' in placed ? [placed.said] : READ_RULES.flatMap((rule) => rule(placed.read))
  } catch (error) {
    // A read the check cannot build fails the run: it is never passed over.
    if (!(error instanceof Error)) throw error
    return [red(`cannot build its request: ${error.message}`)]
  }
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
  return at(
    'connector',
    originsOf(connector)
      .filter((url) => !allowed.includes(url))
      .map((url) => red(`${url} is not an address facts.json allows`)),
  )
}

export async function checkConnector(
  connector: Connector,
  facts: Facts | undefined,
  today: string,
  kit: Kit = KIT,
): Promise<Finding[]> {
  if (facts === undefined) return at('connector', [unchecked('no facts.json')])
  const unprobed = [...(connector.writes ?? []), ...Object.values(connector.readDoor ?? {})]
  return [
    ...outsideAddresses(connector, facts),
    ...connector.operations.flatMap((operation) =>
      at(operation.id, checkRead({ operation, facts, today, kit })),
    ),
    ...(await checkTables(connector, facts, kit)),
    ...unprobed.flatMap(({ id }) => at(id, [unchecked('not compared: no probe')])),
  ]
}
