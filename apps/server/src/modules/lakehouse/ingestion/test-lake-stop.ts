import type { TestContext } from 'node:test'
import { TEST_ORIGIN } from '../../../testing/test-database.ts'
import { until } from '../../../testing/test-until.ts'
import type { LakeCopyOn } from './test-lake-copy.ts'
import { rowOf } from './test-lake-copy.ts'

export function stop(on: LakeCopyOn, connection: string, who = on.ana) {
  return on.hub.app.inject({
    method: 'POST',
    url: `${on.base}/${connection}/lake-copy/run/stop`,
    headers: { origin: TEST_ORIGIN, cookie: who.cookie },
  })
}

export async function answerOf(response: ReturnType<typeof stop>) {
  const answered = await response
  return [answered.statusCode, answered.json()]
}

export const OPEN = { outcome: null, code: null, system_message: null }
export const INTERRUPTED = { outcome: 'INTERRUPTED', code: null, system_message: null }

export async function consumed(t: TestContext, on: LakeCopyOn, run: string) {
  t.after(() => on.hub.lakeRuns.queue.stop())
  await on.hub.lakeRuns.queue.start()
  await until(async () => (await rowOf(on, run))?.outcome !== null, 'the queue closed the round')
}

export function linesOf(on: LakeCopyOn, message: string) {
  return on.hub.lines.filter((line) => line.message === message).map(({ fields }) => fields)
}
