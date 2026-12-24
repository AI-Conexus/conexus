// The rules of a read beside those of its request: its paging, its page size, what it can never send
// and what it answers.
import type { Known, Sent } from './parameters.ts'
import { same, sentBy } from './parameters.ts'
import type { Requests } from './request-rules.ts'
import { inProse, insideRead, REQUEST_RULES, valuesTaken } from './request-rules.ts'
import type { Largest, Read } from './requests.ts'
import type { Rule, Verdict } from './verdict.ts'
import { all, missingFor, noFact, ok, red } from './verdict.ts'

export type ReadRequests = Requests & {
  operation: Read
  largest: Largest
  /** The input fields that change nothing in any request built. */
  unseen: readonly string[]
}

function namesOf(all: readonly { name: string }[]): string {
  return all.map(({ name }) => name).join(', ')
}

function sends(sent: readonly Sent[], known: Known): boolean {
  return sent.some((one) => same(known, one))
}

function everyFieldSeen({ unseen }: ReadRequests): Verdict {
  const [none] = missingFor(
    unseen,
    (fields) => `what the input ${fields} sends: no invented value of it changes the request`,
  )
  return none ?? ok('every input field shows what it sends')
}

/** A read that declares no paging: only a source that shows no list proves it right. */
function unpaged({ facts, parameters, named, complete }: ReadRequests): Verdict {
  const paged = parameters.filter(({ pages }) => pages)
  if (paged.length > 0)
    return red(`the source pages (${namesOf(paged)}) and the read declares no paging`)
  const stated = facts.filter(({ says }) => says.about === 'rows')
  const rows = stated.flatMap(({ says }) => (says.about === 'rows' ? [says.field] : []))
  // An agent's word that there is no list to page is no proof.
  const shown = complete && stated.some(({ by }) => by === 'tool')
  if (shown && rows.every((field) => field === null)) return ok('the answer holds no list to page')
  const unsent = parameters.filter((known) => !sends(named, known))
  const left = unsent.length === 0 ? '' : `; the read never sends ${namesOf(unsent)}`
  return rows.some((field) => field !== null)
    ? noFact(`the source answers a list and no paging parameter was recognised${left}`)
    : noFact(`whether the source answers a list, which the read declares it does not page${left}`)
}

function paged({ parameters, carried, operation }: ReadRequests): Verdict {
  const kind = operation.list?.paging.kind
  const listed = parameters.filter((known) => sends(carried, known))
  return listed.length === 0
    ? noFact(`a parameter that pages the list: the read declares ${kind}`)
    : ok(`the source lists what pages it (${namesOf(listed)})`)
}

function pagingDeclared(read: ReadRequests): Verdict {
  const kind = read.operation.list?.paging.kind ?? 'NONE'
  const corrected = read.parameters.filter((known) => known.corrected)
  return all([
    kind === 'NONE' ? unpaged(read) : paged(read),
    ...corrected.map(({ name, excerpt }) =>
      noFact(`whether "${name}" pages is the agent's word: "${excerpt}"`),
    ),
  ])
}

function largestPageTaken({ largest, parameters }: ReadRequests): Verdict {
  switch (largest.kind) {
    case 'NONE':
      return ok('it asks for no page size')
    case 'UNKNOWN':
      return noFact('its largest page: no request with it can be built')
    case 'REFUSED':
      return red(`declares pages of ${largest.max}, which its own input refuses`)
    case 'SENT': {
      const sizes = sentBy(largest.request).filter(
        ({ value }) => String(value) === `${largest.max}`,
      )
      const none = noFact(`the parameter that carries its page size of ${largest.max}`)
      return valuesTaken(sizes, parameters, none)
    }
    default:
      return largest satisfies never
  }
}

/** A table is asked about each default it leaves out; a read only says which it can never send. */
function defaultsSendable({ parameters, named, carried, complete }: ReadRequests): Verdict {
  const unsent = parameters.filter((known) => !sends([...named, ...carried], known))
  const hidden = unsent.filter((known) => known.default !== undefined && known.default !== '')
  const listed = hidden.map((known) => `${known.name} (${JSON.stringify(known.default)})`)
  return all([
    complete
      ? ok('it can send every parameter the source defaults')
      : noFact('the defaults of parameters the facts do not list'),
    ...(hidden.length === 0
      ? []
      : [noFact(`it never sends what the source defaults: ${listed.join(', ')}`)]),
    ...unsent.flatMap((known) => [...insideRead(known, 'is not sent and is'), ...inProse(known)]),
  ])
}

/** The answer is read by the connector's own code, which no fact is compared with. */
function answerCompared({ facts }: ReadRequests): Verdict {
  const said = facts.map(({ says }) => says)
  const rows = said.flatMap((one) => (one.about === 'rows' ? [one.field] : []))
  const totals = said.flatMap((one) => (one.about === 'total' ? [`"${one.field}"`] : []))
  const errors = said.flatMap((one) => (one.about === 'error' ? [one.status] : []))
  function part(name: string, found: string[]): string {
    return `${name} ${found.length === 0 ? 'not in the source' : found.join(' and ')}`
  }
  const lists = rows.map((field) =>
    field === null ? 'none, it holds no list' : field === '' ? 'the list itself' : `"${field}"`,
  )
  const detail = [part('rows', lists), part('total', totals), part('errors', errors)].join(', ')
  return noFact({ head: "the answer is read by the connector's code", detail })
}

export const READ_RULES = {
  ...REQUEST_RULES,
  everyFieldSeen,
  pagingDeclared,
  largestPageTaken,
  defaultsSendable,
  answerCompared,
} satisfies Record<string, Rule<ReadRequests>>
