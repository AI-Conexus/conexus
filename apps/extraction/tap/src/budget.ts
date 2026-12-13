import type { Connector } from '@conexus/connectors'
import type { PassDeps } from './tries.ts'

/**
 * The pace of a run's calls under the connector's `callLimit` (Airbyte's `MovingWindowCallRatePolicy`):
 * a call of `cost` goes when the costs of the calls in the last `perMs` leave room for it, and waits
 * for the oldest of them to leave the window otherwise. No `units`, no pace.
 */
export function paceOf(
  callLimit: Connector['callLimit'],
  deps: Pick<PassDeps, 'now' | 'sleep'>,
): ((cost: number) => Promise<void>) | undefined {
  const { units, perMs } = callLimit ?? {}
  if (units === undefined || perMs === undefined) return undefined
  const spent: { at: number; cost: number }[] = []
  return async (cost) => {
    for (;;) {
      const now = deps.now()
      while ((spent[0]?.at ?? now) <= now - perMs) spent.shift()
      const used = spent.reduce((sum, call) => sum + call.cost, 0)
      const oldest = spent[0]
      if (oldest === undefined || used + cost <= units) {
        spent.push({ at: now, cost })
        return
      }
      await deps.sleep(oldest.at + perMs - now)
    }
  }
}
