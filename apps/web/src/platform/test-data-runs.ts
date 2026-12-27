import { DAY_HOURS, listDataRuns } from '@conexus/contracts'

/** A day on which nothing ran, as `listDataRuns` answers it. */
export function noRuns() {
  return listDataRuns.success.body.parse({
    day: '2026-11-02',
    runs: [],
    hours: Array.from({ length: DAY_HOURS }, () => ({ ok: 0, failed: 0 })),
  })
}
