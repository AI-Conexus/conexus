// The script every edit runs (card #2350): two people save the same part from one reading, released
// together, and only one of them wins.
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import type { TestDatabase } from '../../testing/test-database.ts'
import { queued, withOwnerLock } from '../../testing/test-database.ts'

type Parts = Readonly<Record<string, unknown>>
type Answered = Readonly<{ statusCode: number; body: string }>

/** One edit as a test drives it: a Hub with something to edit, through the routes a screen calls. */
export type EditCase = (t: TestContext) => Promise<
  Readonly<{
    test: TestDatabase
    /** A statement whose lock holds both saves until both wait. */
    hold: string
    /** The parts as the screen's read answers them. */
    read: () => Promise<Parts>
    save: (body: object) => Promise<Answered>
    /** Two different wanted values of the same part. */
    changes: readonly [Parts, Parts]
    /** What a save leaves behind: a repeat of it changes none of this. */
    count: () => Promise<unknown>
  }>
>

function partsOf(seen: Parts, wanted: Parts): Parts {
  return Object.fromEntries(Object.keys(wanted).map((part) => [part, seen[part]]))
}

export async function editRaces(t: TestContext, editCase: EditCase): Promise<void> {
  const on = await editCase(t)
  const seen = await on.read()
  const bodies = on.changes.map((set) => ({ from: partsOf(seen, set), set }))
  const answers = await withOwnerLock(on.test, on.hold, [], async (release) => {
    const saves = bodies.map((body) => on.save(body))
    await queued(on.test, 2)
    await release()
    return Promise.all(saves)
  })
  // An edit with nothing to answer takes its write with 204.
  const statuses = answers.map(({ statusCode }) => (statusCode === 204 ? 200 : statusCode))
  assert.deepEqual(statuses.toSorted(), [200, 412], answers.map(({ body }) => body).join('\n'))
  const winner = bodies[statuses.indexOf(200)]
  assert.ok(winner !== undefined)
  const stands = partsOf(await on.read(), winner.set)
  assert.deepEqual(stands, winner.set, 'what stands is what the accepted save wanted')

  const left = await on.count()
  const again = await on.save(winner)
  assert.ok(again.statusCode === 200 || again.statusCode === 204, again.body)
  assert.deepEqual(await on.count(), left, 'a repeat writes nothing')

  const unseen = await on.save({ set: winner.set })
  assert.equal(unseen.statusCode, 400, unseen.body)
}
