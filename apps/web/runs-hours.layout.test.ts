import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { getDataRunLog, listDataRuns } from '@conexus/contracts'
import { createHarness, DESKTOP, ok, PHONE } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { OWNER, projectsPage } from './sweep-replies.ts'

// The hour the day is in is named whole, at the first and at the last bar of the strip (card #2472).
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

// The strip shows on a day with a run.
const RUN = {
  kind: 'copy',
  connection: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Loja', connector: 'sankhya' },
  interval: '24h',
  requestedBy: null,
  run: {
    id: '99999999-9999-4999-8999-000000000002',
    startedAt: '2026-11-02T13:00:00.000Z',
    endedAt: '2026-11-02T13:00:03.000Z',
    whole: false,
    attempt: 1,
    read: 2,
    written: 2,
    machine: null,
    stopping: false,
    stoppedBy: null,
    hiddenTable: false,
    changedColumn: null,
    outcome: 'COMPLETE',
  },
} as const

const replies = {
  ...OWNER,
  ...projectsPage(COMPANY.id),
  [`GET /api/companies/${COMPANY.id}/data-runs`]: ok(listDataRuns, {
    day: '2026-11-02',
    runs: [RUN],
    hours: Array.from({ length: 24 }, () => ({ ok: 0, failed: 0 })),
  }),
  [`GET /api/companies/${COMPANY.id}/data-runs/copy/${RUN.run.id}/log`]: ok(getDataRunLog, {
    kind: 'UNAVAILABLE',
  }),
}

for (const hour of [0, 1, 22, 23]) {
  for (const viewport of [DESKTOP, PHONE]) {
    test(`at ${hour}h, ${viewport.width} wide, the current hour is read whole`, async () => {
      // São Paulo is three hours behind UTC.
      const page = await harness.open(`/${COMPANY.nickname}/data/runs`, {
        viewport,
        replies,
        now: Date.UTC(2026, 10, 2, hour + 3, 30),
      })
      const label = page.getByText(`${hour}h · agora`)
      await label.waitFor({ timeout: 10_000 })
      const [text, strip] = await Promise.all([
        label.boundingBox(),
        page.locator('.recharts-surface').boundingBox(),
      ])
      assert.ok(text && strip)
      assert.ok(text.x >= strip.x, `starts ${strip.x - text.x}px before the strip`)
      assert.ok(
        text.x + text.width <= strip.x + strip.width,
        `ends ${text.x + text.width - strip.x - strip.width}px after the strip`,
      )
      await page.close()
    })
  }
}
