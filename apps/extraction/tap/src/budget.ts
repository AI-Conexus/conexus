import type { Connector } from '@conexus/connectors'
import type { PassDeps } from './tries.ts'

/**
 * The pace of a run's calls under the connector's `callLimit` (Airbyte's `MovingWindowCallRatePolicy`):
 * a call of `cost` goes when the costs of the calls in the last `perMs` leave room for it, and waits
 * for the oldest of them to leave the window otherwise. No `units`, no pace. The read's signal ends
 * the wait, for a caller that aborts it: the tap's run never does, and a stopped tap ends with its
 * process.
 */
export function paceOf(
  callLimit: Connector['callLimit'],
  deps: Pick<PassDeps, 'now' | 'sleep'>,
): ((cost: number, signal: AbortSignal) => Promise<void>) | undefined {
  const { units, perMs } = callLimit ?? {}
  if (units === undefined || perMs === undefined) return undefined
  const spent: { at: number; cost: number }[] = []
  return async (cost, signal) => {
    for (;;) {
      signal.throwIfAborted()
      const now = deps.now()
      while ((spent[0]?.at ?? now) <= now - perMs) spent.shift()
      const used = spent.reduce((sum, call) => sum + call.cost, 0)
      const oldest = spent[0]
      if (oldest === undefined || used + cost <= units) {
        spent.push({ at: now, cost })
        return
      }
      await untilAborted(deps.sleep(oldest.at + perMs - now), signal)
    }
  }
}

/** The wait, or the signal's end, whichever comes first: a cancelled copy never sits out the pace. */
function untilAborted(wait: Promise<void>, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise((resolve, reject) => {
    function stop() {
      reject(signal.reason)
    }
    signal.addEventListener('abort', stop, { once: true })
    wait.then(() => {
      signal.removeEventListener('abort', stop)
      resolve()
    }, reject)
  })
}
