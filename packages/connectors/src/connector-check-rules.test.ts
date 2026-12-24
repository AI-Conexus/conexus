// The premise two reviews broke: a rule with nothing to compare with must say so. These hold for
// every rule there is, and one more does not compile until its case is here.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { Connector } from '@conexus/connector-sdk'
import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import type { Facts, Says } from '../scripts/facts.ts'
import { NO_FACTS } from '../scripts/facts.ts'
import { READ_RULES } from '../scripts/read-rules.ts'
import { checkConnector } from '../scripts/rules.ts'
import { TABLE_RULES } from '../scripts/table-rules.ts'
import type { Rule } from '../scripts/verdict.ts'
import { noFact, ok, reportOf } from '../scripts/verdict.ts'
import {
  copying,
  factsOf,
  ROUTE,
  reading,
  stating,
  TABLE,
  TODAY,
  UNPAGED,
} from './check-fixture.ts'
import { meuSistema } from './meu-sistema/definition.ts'
import { apiOf, STATUS } from './openapi-fixture.ts'

type RuleName = keyof typeof READ_RULES | keyof typeof TABLE_RULES
type Case = { connector: Connector; facts: Facts; today?: string }

/** The facts without what `drop` picks, or with a part of it left out. */
function dropping(facts: Facts, change: (says: Says) => Says | null): Facts {
  const kept = (facts.routes[ROUTE] ?? []).flatMap((fact) => {
    const says = change(fact.says)
    return says === null ? [] : [{ ...fact, says }]
  })
  return { ...facts, routes: { [ROUTE]: kept } }
}

const AGENT_ONLY = stating(NO_FACTS, [{ says: { about: 'route' }, excerpt: 'GET /registros' }])
const fixed = copying(
  reading({ ...UNPAGED, input: z.object({}), request: () => get('/registros', { status: 'ON' }) }),
)
const FIXED = factsOf(apiOf([STATUS], { properties: { id: { type: 'string' } } }))
const pagedTable = copying(meuSistema)
const LIMITLESS = dropping(factsOf(), (says) =>
  says.about === 'parameter' ? { ...says, max: undefined } : says,
)

/**
 * Per rule, a case it finds right and the same one without what it compares with. A new rule does
 * not compile until its case is here. `answerCompared` has no comparison, so nothing makes it OK.
 */
const NEEDS: Record<RuleName, { right: Case | null; without: Case }> = {
  readFromTheFile: {
    right: { connector: fixed, facts: FIXED },
    without: { connector: fixed, facts: AGENT_ONLY },
  },
  readLately: {
    right: { connector: fixed, facts: FIXED },
    without: { connector: fixed, facts: FIXED, today: '2027-12-24' },
  },
  saidBeside: {
    right: { connector: fixed, facts: FIXED },
    without: { connector: fixed, facts: AGENT_ONLY },
  },
  namesListed: {
    right: { connector: fixed, facts: FIXED },
    without: { connector: fixed, facts: AGENT_ONLY },
  },
  allRequiredSent: {
    right: { connector: fixed, facts: FIXED },
    without: { connector: fixed, facts: AGENT_ONLY },
  },
  realValuesTaken: {
    right: { connector: fixed, facts: FIXED },
    without: {
      connector: fixed,
      facts: dropping(FIXED, (says) =>
        says.about === 'parameter' ? { ...says, values: undefined } : says,
      ),
    },
  },
  everyFieldSeen: {
    right: { connector: pagedTable, facts: factsOf() },
    without: {
      connector: reading({ request: () => get('/registros', { limit: 5 }) }),
      facts: factsOf(),
    },
  },
  pagingDeclared: {
    right: { connector: fixed, facts: FIXED },
    without: {
      connector: fixed,
      facts: dropping(FIXED, (says) => (says.about === 'rows' ? null : says)),
    },
  },
  largestPageTaken: {
    right: { connector: pagedTable, facts: factsOf() },
    without: { connector: pagedTable, facts: LIMITLESS },
  },
  defaultsSendable: {
    right: { connector: fixed, facts: FIXED },
    without: { connector: fixed, facts: AGENT_ONLY },
  },
  answerCompared: { right: null, without: { connector: fixed, facts: FIXED } },
  defaultsAnswered: {
    right: { connector: fixed, facts: FIXED },
    without: { connector: fixed, facts: AGENT_ONLY },
  },
  changesCompared: {
    right: { connector: fixed, facts: FIXED },
    without: {
      connector: copying(
        reading({ list: { paging: { kind: 'NONE' }, changed: { input: 'cursor', field: 'id' } } }),
        { ...TABLE, mode: { kind: 'CHANGED', column: 'id', registry: false } },
      ),
      facts: factsOf(),
    },
  },
}

async function verdictsOf(rule: string, { connector, facts, today = TODAY }: Case) {
  const found = (await checkConnector(connector, facts, today)).filter((one) => one.rule === rule)
  assert.ok(found.length > 0, `${rule} said nothing`)
  return found.map(({ verdict }) => verdict)
}

for (const [rule, { right, without }] of Object.entries(NEEDS))
  test(`${rule}: with nothing to compare with it is not checked, never right`, async () => {
    if (right !== null)
      for (const verdict of await verdictsOf(rule, right)) assert.equal(verdict.kind, 'OK')
    for (const verdict of await verdictsOf(rule, without)) assert.equal(verdict.kind, 'NO_FACT')
  })

test('every rule answers for every read and every table', async () => {
  const judged = await checkConnector(pagedTable, factsOf(), TODAY)
  function rulesOf(where: string) {
    return judged.filter((one) => one.where === where).map(({ rule }) => rule)
  }
  assert.deepEqual(rulesOf('registros'), Object.keys(READ_RULES))
  assert.deepEqual(rulesOf('table registros'), Object.keys(TABLE_RULES))
})

test('a route with no other fact is right for no rule that needs one', async () => {
  const judged = await checkConnector(pagedTable, AGENT_ONLY, '2027-12-24')
  const right = judged.filter(({ verdict }) => verdict.kind === 'OK').map(({ rule }) => rule)
  // Neither compares with a fact: one reads the input, the other the table's own mode.
  assert.deepEqual(right, ['everyFieldSeen', 'changesCompared'])
})

test('green is only every rule right, and a rule that says nothing does not compile', () => {
  const at = { where: 'x', rule: 'x' }
  assert.equal(reportOf([{ ...at, verdict: ok('a') }]).green, true)
  assert.equal(
    reportOf([
      { ...at, verdict: ok('a') },
      { ...at, verdict: noFact('b') },
    ]).green,
    false,
  )
  assert.equal(reportOf([]).green, false)
  // @ts-expect-error a rule must return a verdict
  const silent: Rule<unknown> = () => undefined
  // @ts-expect-error an empty list is no verdict
  const empty: Rule<unknown> = () => []
  // @ts-expect-error an OK names what it compared
  const bare: Rule<unknown> = () => ({ kind: 'OK', compared: [] })
  assert.equal([silent, empty, bare].length, 3)
})
