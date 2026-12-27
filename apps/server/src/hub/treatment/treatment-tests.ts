import type { ConnectionId, LakeTableName, ModelRunView } from '@conexus/contracts'
import { TestView, TreatTest } from '@conexus/contracts'
import type { MoldTest } from '../../modules/connectors/index.ts'

/** A copied table that has a mold, as `models.ts` reads it. */
export type MoldedTable = Readonly<{
  connectionId: ConnectionId
  source: string
  name: LakeTableName
  silverName: LakeTableName
  treated: Readonly<{ moldTests: readonly MoldTest[] }>
}>

/**
 * The tests of one table's mold, as the task reads them. A relation names the lake name of the target
 * table of the same connection, and goes when the connection does not copy it (F16).
 */
export function moldTestsOf(molded: readonly MoldedTable[], at: MoldedTable): TreatTest[] {
  return at.treated.moldTests.flatMap(({ test, target }) => {
    if (test.kind !== 'RELATIONSHIP') return [TreatTest.parse(test)]
    const to = molded.find(
      (each) => each.connectionId === at.connectionId && each.source === target,
    )
    if (to === undefined) return []
    return [
      TreatTest.parse({
        ...test,
        to: { layer: 'silver', table: to.silverName, column: test.to.column },
      }),
    ]
  })
}

/** Each test with its place of origin and its result in the model's last run, if that run ran it. */
export function testViewsOf(
  tests: readonly TreatTest[],
  origin: TestView['origin'],
  lastRun: ModelRunView | null,
): TestView[] {
  const ended =
    lastRun?.status === 'BUILT' || lastRun?.status === 'HELD' ? (lastRun.tests ?? []) : []
  return tests.map((test) =>
    TestView.parse({ test, origin, last: ended.find(({ id }) => id === test.id) ?? null }),
  )
}
