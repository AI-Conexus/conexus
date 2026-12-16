import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { atRest } from './at-rest.ts'
import { createHarness } from './layout-harness.ts'
import type { Capture } from './parity.ts'
import { differencesOf } from './parity.ts'
import { CAPTURES, PARITY_STATES } from './parity-captures.ts'
import { STATES } from './sweep-states.ts'

// One case per approved capture of card #2265 (criteria 1 and 2): the page in the harness state with
// the capture's shape of data, measured element by element against the PNG. The elements that
// differ must be exactly those still waiting for their unit or card: a new one is a regression, and
// one that started to match without its unit taking it off `waiting` is a stale promise.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

async function differences(capture: Capture) {
  const state = [...STATES, ...PARITY_STATES].find((one) => one.name === capture.state)
  if (state === undefined) throw new Error(`${capture.name}: no state "${capture.state}"`)
  const page = await harness.open(state.path, {
    viewport: capture.viewport,
    replies: state.replies,
    userAgent: state.userAgent,
  })
  await state.settle(page)
  await atRest(page)
  try {
    return { page, found: await differencesOf(page, capture) }
  } catch (error) {
    await page.close()
    throw error
  }
}

describe('igual ao protótipo', { concurrency: 2 }, () => {
  for (const capture of CAPTURES) {
    test(`${capture.name}: só difere o que espera a sua unidade`, async () => {
      const { page, found } = await differences(capture)
      assert.deepEqual(found, Object.keys(capture.waiting).toSorted())
      await page.close()
    })
  }
})

const FIRST = CAPTURES[0]

test('uma diferença aceita sem palavras faz o caso falhar', async () => {
  assert.ok(FIRST, 'no capture')
  const unworded: Capture = {
    ...FIRST,
    accepted: [
      ...FIRST.accepted,
      { what: 'algo', words: ' ', link: 'https://example.test', keys: [] },
    ],
  }
  await assert.rejects(differences(unworded), /has no founder's words/)
})

test('toda diferença aceita tem as palavras do fundador e o link delas', () => {
  for (const capture of CAPTURES) {
    for (const row of capture.accepted) {
      assert.notEqual(row.words.trim(), '', `${capture.name}: "${row.what}"`)
      assert.match(row.link, /^https:\/\/github\.com\/AI-Conexus\/conexus\/issues\/\d+/)
    }
  }
})
