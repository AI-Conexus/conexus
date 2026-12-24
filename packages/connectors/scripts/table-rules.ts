// The rules of a table beside those of its request: a source default it does not send may leave rows
// out of the lake.
import { isDeepStrictEqual } from 'node:util'
import type { Facts } from './facts.ts'
import type { Known } from './parameters.ts'
import { same } from './parameters.ts'
import type { Requests } from './request-rules.ts'
import { inProse, insideRead, REQUEST_RULES } from './request-rules.ts'
import type { Table } from './requests.ts'
import type { Rule, Verdict } from './verdict.ts'
import { all, ask, missingFor, noFact, ok } from './verdict.ts'

export type TableRequests = Requests & { table: Table; answers: Facts['answers'] }

function defaultAnswered({ name, default: value }: Known, { table, answers }: TableRequests) {
  const says = `"${name}" is not sent and the source defaults it to ${JSON.stringify(value)}`
  // An answer holds for the default it was given for: a new one is a new question.
  const found = answers.find(
    (one) =>
      one.table === table.name && one.parameter === name && isDeepStrictEqual(one.default, value),
  )
  if (found === undefined) return ask(says)
  return found.answer === 'gate-2'
    ? noFact(`${says}: to measure at gate 2, ${found.why}`)
    : ok(`${says}: it hides no row, ${found.why}`)
}

function defaultsAnswered(requests: TableRequests): Verdict {
  const { parameters, real, carried, complete } = requests
  const sent = [...real.flatMap((one) => one.sent), ...carried]
  const unsent = parameters.filter(
    (known) => known.in !== 'path' && !sent.some((one) => same(known, one)),
  )
  const defaulted = unsent.filter((known) => known.default !== undefined)
  const unsaid = unsent.filter(
    (known) => known.default === undefined && !known.required && !known.proseDefault,
  )
  return all([
    complete
      ? ok('the source lists every parameter')
      : noFact('the defaults of parameters the facts do not list'),
    // An empty text is a default that filters nothing.
    ...defaulted
      .filter((known) => known.default !== '')
      .map((known) => defaultAnswered(known, requests)),
    ...missingFor(
      unsaid.map(({ name }) => name),
      (names) => `the source states no default for what it does not send: ${names}`,
    ),
    ...unsent.flatMap((known) => [...insideRead(known, 'is not sent and is'), ...inProse(known)]),
  ])
}

/** Only the first request of a whole copy is built. */
function changesCompared({ table }: TableRequests): Verdict {
  return table.mode.kind === 'FULL'
    ? ok('it is read whole every time')
    : noFact(`the request of a ${table.mode.kind} round: only a whole copy's first page is built`)
}

export const TABLE_RULES = {
  ...REQUEST_RULES,
  defaultsAnswered,
  changesCompared,
} satisfies Record<string, Rule<TableRequests>>
