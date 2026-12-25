// The verdict of each thing the proof can observe: equal, different or not proved.
import assert from 'node:assert/strict'
import test from 'node:test'
import { judge } from '../scripts/live-judge.ts'
import type { ListSeen, Observed } from '../scripts/live-run.ts'

function said(seen: Observed, screen?: number): string {
  const key = `${seen.part}.${seen.name}`
  const [line] = judge([seen], screen === undefined ? {} : { [key]: screen })
  assert.ok(line)
  return `${line.verdict}: ${line.why}`
}

const TWO: ListSeen = { paged: true, first: 2, second: 2, ended: false, repeated: false }

function read(change: Partial<ListSeen>): Observed {
  return { part: 'read', name: 'r', stop: null, list: { ...TWO, ...change } }
}

function table(change: Partial<Extract<Observed, { part: 'table' }>>): Observed {
  return {
    part: 'table',
    name: 't',
    label: 'T',
    stop: null,
    rows: 5,
    clashed: false,
    ...change,
  }
}

test('a read is equal only when a count of the whole was compared with the screen', () => {
  assert.equal(said(read({ ended: true }), 4), 'EQUAL: 4 read, 4 on the screen')
  assert.equal(said(read({ ended: true }), 9), 'DIFFERENT: 4 read, 9 on the screen')
  assert.equal(
    said(read({})),
    'NOT PROVED: 4 rows answered and more follow: no count of the whole to compare',
  )
  assert.equal(said(read({ repeated: true })), 'DIFFERENT: a row came on both pages')
  assert.equal(said(read({ second: null, ended: true })), 'NOT PROVED: 2 rows and no second page')
  assert.equal(
    said(read({ second: null, ended: true }), 2),
    'NOT PROVED: 2 rows and no second page',
  )
  assert.equal(said(read({ second: null, ended: true }), 7), 'DIFFERENT: 2 read, 7 on the screen')
  assert.equal(
    said(read({ paged: false, second: null, ended: true }), 2),
    'EQUAL: 2 read, 2 on the screen',
  )
  assert.throws(() => said(read({}), 999), /no count is compared with: read\.r/)
  assert.throws(() => said(read({ paged: false, second: null }), 2), /no count is compared with/)
  const listless: Observed = { part: 'read', name: 'r', stop: null, list: null }
  assert.equal(said(listless), 'NOT PROVED: answered, not a list: nothing to compare')
  assert.throws(() => said(listless, 1), /no count is compared with/)
})

test('a filter that answered proves nothing of what it filtered', () => {
  const filter: Observed = { part: 'filter', name: 'r.f', stop: null }
  assert.equal(said(filter), 'NOT PROVED: answered: what it filtered is not compared')
})

test('a read the system refused is different; one the proof could not ask is not proved', () => {
  const refused: Observed = {
    part: 'read',
    name: 'r',
    stop: { code: 'REFUSED', status: 403 },
    list: null,
  }
  assert.equal(said(refused), 'DIFFERENT: REFUSED (403)')
  for (const code of ['BUSY', 'UNREACHABLE', 'COPY_SOURCE_UNREACHABLE', 'NEVER_ENDS']) {
    const stop = { code, status: null }
    assert.equal(said({ ...refused, stop }), `NOT PROVED: ${code}`)
    assert.equal(said(table({ stop })), `NOT PROVED: ${code}`)
  }
  const skipped: Observed = { part: 'read', name: 'r', stop: 'NO_PROBE', list: null }
  assert.equal(said(skipped), 'NOT PROVED: no earlier read gave what its probe needs')
})

test('a table is judged against the screen alone, and an empty one proves nothing', () => {
  assert.equal(said(table({}), 5), 'EQUAL: 5 read, 5 on the screen')
  assert.equal(said(table({}), 6), 'DIFFERENT: 5 read, 6 on the screen')
  assert.equal(said(table({})), 'NOT PROVED: 5 read, no count from the system’s screen')
  assert.equal(said(table({ rows: 0 }), 0), 'NOT PROVED: empty: an empty account proves nothing')
  assert.equal(said(table({ rows: 0 }), 3), 'DIFFERENT: 0 read, 3 on the screen')
  assert.equal(said(table({ clashed: true }), 5), 'DIFFERENT: one key came with two different rows')
  const stop = { code: 'NOT_IN_SOURCE', status: null }
  assert.equal(said(table({ stop }), 5), 'DIFFERENT: NOT_IN_SOURCE')
})

test('a login, a renewal and a logout are done, refused or not offered, never equal', () => {
  type Step = Extract<Observed, { part: 'login' | 'renew' | 'disconnect' }>
  function step(stop: Step['stop']): Observed {
    return { part: 'renew', name: 'c', stop }
  }
  assert.equal(said(step(null)), 'DONE: answered')
  assert.equal(said(step('NONE')), 'NOT PROVED: the connector declares none')
  assert.equal(said(step({ code: 'GRANT_REFUSED', status: 400 })), 'DIFFERENT: GRANT_REFUSED (400)')
  assert.equal(said(step({ code: 'NOT_REVOKED', status: 429 })), 'NOT PROVED: NOT_REVOKED (429)')
})
