// The rules any request is under: a read's own, and the one a copy sends for a table. Each compares
// the request with the facts of its route, and names the fact when there is none to compare with.
import type { Fact } from './facts.ts'
import type { Known, Sent } from './parameters.ts'
import { distinct, same } from './parameters.ts'
import type { Rule, Verdict } from './verdict.ts'
import { all, each, missingFor, noFact, ok, red } from './verdict.ts'

/** A source not read again for longer than this no longer speaks for the provider. */
const FRESH_DAYS = 35

/** Requests that go to one route, beside what the facts say of that route. */
export type Requests = {
  facts: readonly Fact[]
  parameters: readonly Known[]
  /** The tool read the route from an OpenAPI file, which lists every parameter it has. */
  complete: boolean
  /** What each request with real values sends: the probe, or a copy's first page. */
  real: readonly { sent: Sent[]; hasBody: boolean }[]
  /** Every parameter any request sends, those of invented inputs too. */
  named: readonly Sent[]
  /** Values an input the read takes would send, from the lists of its own schema. */
  choices: readonly Sent[]
  /** The parameters that carry the read's paging. */
  carried: readonly Sent[]
  today: string
}

function knownFor(parameters: readonly Known[], sent: Sent): Known | undefined {
  return parameters.find((one) => same(one, sent))
}

const BY_AGENT = 'an OpenAPI file of this route: facts by the agent only; open each excerpt'

function readFromTheFile({ facts, complete }: Requests): Verdict {
  const [first] = facts
  return complete && first !== undefined ? ok(`read from ${first.address}`) : noFact(BY_AGENT)
}

function readLately({ facts, today }: Requests): Verdict {
  const dates = facts.map(({ date }) => date).toSorted()
  const [oldest = ''] = dates
  const latest = dates.at(-1) ?? ''
  const days = (Date.parse(today) - Date.parse(oldest)) / 86_400_000
  if (latest > today) return noFact(`a reading of the source: ${latest} is after today`)
  return days <= FRESH_DAYS
    ? ok(`source read on ${oldest}`)
    : noFact(
        `source read on ${oldest}, over ${FRESH_DAYS} days ago: read it again with connector-source`,
      )
}

/** What the source says that no rule compares. */
function said(also: readonly string[], of: string): Verdict[] {
  return also.length === 0 ? [] : [noFact(`${of}: ${[...new Set(also)].join('; ')}`)]
}

/**
 * What the source says beside its schemas, of the route and of every parameter any request names: it
 * is a fact of the parameter, whatever value is sent and whether the probe sends it.
 */
function saidBeside({ facts, parameters, named, complete }: Requests): Verdict {
  const route = facts.flatMap(({ says }) => (says.about === 'route' ? (says.also ?? []) : []))
  const beside = [
    ...said(route, 'the source also says of this route'),
    ...distinct(named).flatMap((sent) =>
      said(knownFor(parameters, sent)?.also ?? [], `the source also says of "${sent.name}"`),
    ),
    // Only the tool reads what stands beside a schema.
    ...(complete ? [] : [noFact(BY_AGENT)]),
  ]
  return each(beside, (verdict) => verdict, ok('the source says nothing beside its schemas'))
}

function nameListed(sent: Sent, { parameters, complete }: Requests): Verdict {
  const { name } = sent
  const known = knownFor(parameters, sent)
  if (name === '') return noFact('the body is no object of named fields: it is not compared')
  if (known === undefined)
    // The prefix a route is recorded under, or a header, is not always in the file's list.
    return complete && sent.in !== 'path' && sent.in !== 'header'
      ? red(`sends "${name}", which the source does not list`)
      : noFact(`the source says nothing about "${name}"`)
  return complete && !known.listed
    ? noFact(`"${name}" is stated by the agent only: "${known.excerpt}"`)
    : ok(`the source lists "${name}"`)
}

function namesListed(requests: Requests): Verdict {
  return each(
    distinct(requests.named),
    (sent) => nameListed(sent, requests),
    ok('it sends no parameter'),
  )
}

function requiredSent(known: Known, { real, named }: Requests): Verdict {
  const { name } = known
  function sentIn(sent: readonly Sent[]): boolean {
    return sent.some((one) => same(known, one))
  }
  // A part of the path is filled in the route itself.
  if (known.in === 'path') return ok(`"${name}" is a part of the route`)
  if (real.length > 0 && real.every(({ sent }) => sentIn(sent)))
    return ok(`it sends the required "${name}"`)
  // The executor may add a header (`Authorization`), so its absence here proves nothing.
  if (known.in === 'header' || known.in === 'cookie')
    return noFact(`the required ${known.in} "${name}" is not compared`)
  if (real.length === 0 && sentIn(named))
    return noFact(`no request with real values shows the required "${name}"`)
  return red(`does not send the required "${name}"`)
}

function allRequiredSent(requests: Requests): Verdict {
  const { facts, parameters, complete, real } = requests
  const asksBody = facts.some(({ says }) => says.about === 'route' && says.bodyRequired)
  const noBody = real.some(({ hasBody }) => !hasBody)
  return all([
    complete ? ok('every required parameter is listed') : noFact('what else the source requires'),
    asksBody && noBody ? red('does not send the required body') : ok('no body is missing'),
    ...parameters.filter(({ required }) => required).map((known) => requiredSent(known, requests)),
  ])
}

/** The plain values a parameter carries: a list's, whether sent as one or as text with commas. */
function piecesOf(value: unknown, known: Known): unknown[] {
  if (Array.isArray(value)) return value.flatMap((one) => piecesOf(one, known))
  return known.list && typeof value === 'string' ? value.split(',') : [value]
}

export function numberOf(piece: unknown): number {
  return typeof piece === 'number' || (typeof piece === 'string' && piece !== '')
    ? Number(piece)
    : Number.NaN
}

/** How a value breaks what the source limits it to; null when it breaks nothing the source states. */
function broken(piece: unknown, { min, max, above, below, values }: Known): string | null {
  const number = numberOf(piece)
  const limited = [min, max, above, below].some((limit) => limit !== undefined)
  if (values !== undefined && !values.map(String).includes(String(piece)))
    return `not one of ${values.join(', ')}`
  if (limited && Number.isNaN(number)) return 'which is no number, and the source limits it'
  if (max !== undefined && number > max) return `over the source's maximum ${max}`
  if (below !== undefined && number >= below) return `not below the source's limit ${below}`
  if (min !== undefined && number < min) return `under the source's minimum ${min}`
  if (above !== undefined && number <= above) return `not above the source's limit ${above}`
  return null
}

const MAXIMUM = 'maximum'
const VALUES = 'accepted values'

/** A default only the prose holds: one line of its own, so a list of names never hides it. */
export function inProse({ name, proseDefault }: Known): Verdict[] {
  return proseDefault
    ? [noFact(`"${name}" is not sent and its description speaks of a default: read the source`)]
    : []
}

/** An object is named with its fields: a default inside it may hide rows too. */
export function insideRead({ name, inside }: Known, how: 'is' | 'is not sent and is'): Verdict[] {
  return inside.length === 0
    ? []
    : [noFact(`"${name}" ${how} not read inside: ${inside.join(', ')}`)]
}

/** What one sent value is against the source; the limit the source does not state is `lacking`. */
function valueTaken({ name, value }: Sent, known: Known): { verdict: Verdict; lacking: string[] } {
  const pieces = piecesOf(value, known)
  const plain = pieces.filter((piece) => piece !== null && typeof piece !== 'object')
  const wrong = plain.map((piece) => broken(piece, known)).find((why) => why !== null)
  const numeric = plain.length > 0 && plain.every((piece) => !Number.isNaN(numberOf(piece)))
  const topped = numeric && (known.max !== undefined || known.below !== undefined)
  const stated = known.values !== undefined || topped
  return {
    lacking: stated && plain.length === pieces.length ? [] : [numeric ? MAXIMUM : VALUES],
    verdict: all([
      wrong ? red(`sends "${name}" ${value}, ${wrong}`) : ok(`"${name}" ${JSON.stringify(value)}`),
      ...insideRead(known, 'is'),
      ...known.limitedByAgent.map((quote) =>
        noFact(`the limit of "${name}" is the agent's word: "${quote}"`),
      ),
      ...missingFor(known.unread, (limits) => `the source also limits "${name}" by ${limits}`),
    ]),
  }
}

/** Every sent value against the source, with each limit it does not state said once. */
export function valuesTaken(
  sent: readonly Sent[],
  parameters: readonly Known[],
  none: Verdict,
): Verdict {
  const taken = sent.map((one) => {
    const known = knownFor(parameters, one)
    // A fixed text may fill a route's part by mistake, so the part's value is shown.
    const shown = one.in === 'path' ? `${one.name} = ${one.value}` : one.name
    const said = known ? valueTaken(one, known) : { verdict: null, lacking: [VALUES] }
    return { shown, ...said }
  })
  function without(limit: string): string[] {
    return taken.filter(({ lacking }) => lacking.includes(limit)).map(({ shown }) => shown)
  }
  return each(
    [
      ...taken.flatMap(({ verdict }) => (verdict === null ? [] : [verdict])),
      ...[MAXIMUM, VALUES].flatMap((limit) =>
        missingFor(without(limit), (names) => `the source states no ${limit} for ${names}`),
      ),
    ],
    (verdict) => verdict,
    none,
  )
}

function isLimited({ values, min, max, above, below }: Known): boolean {
  return [values, min, max, above, below].some((limit) => limit !== undefined)
}

/** What no real request shows: a parameter it does not send, or another value of one it does. */
function valuesUnseen({ real, named, choices, parameters }: Requests): Verdict[] {
  const sent = real.flatMap((one) => one.sent)
  const absent = distinct(named).filter((one) => !sent.some((other) => same(one, other)))
  const other = distinct(named.filter((one) => !sentAlready(one, [...sent, ...choices]))).filter(
    (one) => {
      const known = knownFor(parameters, one)
      return known !== undefined && isLimited(known) && !absent.some((gone) => same(gone, one))
    },
  )
  return [
    ...missingFor(
      absent.map(({ name }) => name),
      (names) => `the values of ${names}: only an input fills them`,
    ),
    ...missingFor(
      other.map(({ name }) => name),
      (names) => `the other values of ${names}: only an input fills them`,
    ),
  ]
}

function sentAlready(one: Sent, sent: readonly Sent[]): boolean {
  return sent.some((other) => same(one, other) && String(other.value) === String(one.value))
}

function realValuesTaken(requests: Requests): Verdict {
  const { real, choices, carried, parameters } = requests
  const sent = real.flatMap((one) => one.sent)
  // The real ones are judged below, and the paging's own by its largest page; each other is said once.
  const judgedElsewhere = [...sent, ...carried]
  const others = choices.filter(
    (one, at) => !sentAlready(one, [...judgedElsewhere, ...choices.slice(0, at)]),
  )
  const refused = others.flatMap((one) => {
    const known = knownFor(parameters, one)
    const wrong = known && piecesOf(one.value, known).map((piece) => broken(piece, known))
    const [why] = (wrong ?? []).filter((found) => found !== null)
    return why === undefined ? [] : [red(`its input takes "${one.name}" ${one.value}, ${why}`)]
  })
  return all([
    valuesTaken(sent, parameters, ok('no request with real values sends a parameter')),
    ...refused,
    ...valuesUnseen(requests),
  ])
}

export const REQUEST_RULES = {
  readFromTheFile,
  readLately,
  saidBeside,
  namesListed,
  allRequiredSent,
  realValuesTaken,
} satisfies Record<string, Rule<Requests>>
