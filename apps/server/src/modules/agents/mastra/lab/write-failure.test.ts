import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { Dataset } from '@mastra/core/datasets'
import { ended, KEY, labOn } from './test-comparisons.ts'

/** The nth result write of a comparison, counted from 1, is canceled by the database when `fails` says so. */
function cancelWrites(t: TestContext, fails: (write: number) => boolean) {
  const submit = Dataset.prototype.submitExperimentResult
  let writes = 0
  t.mock.method(
    Dataset.prototype,
    'submitExperimentResult',
    async function (this: Dataset, input: Parameters<typeof submit>[0]) {
      writes += 1
      if (fails(writes)) throw new Error('canceling statement due to statement timeout')
      return submit.call(this, input)
    },
  )
}

test('a result write the database cancels once loses nothing', async (t) => {
  cancelWrites(t, (write) => write === 5)
  const on = await labOn(t)
  const done = await ended(on, on.comparisons, await on.comparisons.start(KEY, on.asked, 15))
  assert.equal(done.state === 'finished' ? done.candidate.answered : JSON.stringify(done), 35)
  assert.equal(done.state === 'finished' && done.baseline.answered, 35)
})

test('a database that stays down ends the comparison as failed, with what it had cost', async (t) => {
  cancelWrites(t, (write) => write >= 5)
  const on = await labOn(t)
  const done = await ended(on, on.comparisons, await on.comparisons.start(KEY, on.asked, 15))
  assert.equal(done.state === 'failed' && done.code, 'RUN_FAILED')
  assert.ok(done.state === 'failed' && (done.costUsd ?? 0) > 0, JSON.stringify(done))
})
