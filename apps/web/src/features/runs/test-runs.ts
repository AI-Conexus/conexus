import type { DataRuns } from '@conexus/contracts'
import { countedAs, DAY_HOURS, DataRun, listDataRuns } from '@conexus/contracts'
import { lakeRun } from '../catalog/test-hub.tsx'

// The day's runs as the Hub answers them, in São Paulo's morning (13:00Z is 10:00 there).

const AT = '2026-11-02T13:00:00.000Z'
const DONE_AT = '2026-11-02T13:05:00.000Z'

let made = 0
function nextId(): string {
  made += 1
  return `99999999-9999-4999-8999-${String(made).padStart(12, '0')}`
}

/** A copy of the Matriz; `fields` turn its round into another outcome. */
export function ran(fields: Record<string, unknown> = {}): DataRun {
  const run = lakeRun({ id: nextId(), ...fields })
  return DataRun.parse({
    kind: 'copy',
    connection: {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'Matriz',
      connector: 'sankhya',
    },
    interval: '24h',
    requestedBy: null,
    run,
  })
}

export const FELL = {
  outcome: 'ERROR',
  code: 'COPY_SOURCE_UNREACHABLE',
  failedTable: null,
  system: null,
  read: 0,
  written: 0,
}

type Treated = {
  result?: 'BUILT' | 'FAILED' | 'HELD' | 'SKIPPED'
  state?: 'RUNNING' | 'STOPPED' | 'FAILED'
}

const RESULTS = {
  BUILT: { status: 'BUILT', rows: 2, at: DONE_AT },
  FAILED: { status: 'FAILED', failure: 'TREAT_ENGINE_FAILED', line: null, at: DONE_AT },
  HELD: { status: 'HELD', tests: [], at: DONE_AT },
  SKIPPED: { status: 'SKIPPED', at: DONE_AT },
}

const RUNS = {
  RUNNING: { state: 'RUNNING', since: AT, stopping: false },
  STOPPED: { state: 'STOPPED', stoppedBy: null, at: DONE_AT },
  FAILED: { state: 'FAILED', failure: 'TREAT_START_FAILED', at: DONE_AT },
}

/** A treatment run of `venda`; with `state` it reached no table, else its one table ended as `result`. */
export function treated(of: Treated = {}): DataRun {
  const { result = 'BUILT', state } = of
  return DataRun.parse({
    kind: 'treatment',
    id: nextId(),
    cause: 'COPY',
    run: state === undefined ? { state: 'DONE', at: DONE_AT } : RUNS[state],
    startedAt: AT,
    requestedBy: null,
    measure: null,
    models:
      state === undefined
        ? [{ name: 'venda', layer: 'gold', version: 2, result: RESULTS[result] }]
        : [],
  })
}

/** The answer of `listDataRuns` for these runs, the hours counted as the Hub counts them. */
export function dayOfRuns(runs: readonly DataRun[]): DataRuns {
  const hours = Array.from({ length: DAY_HOURS }, () => ({ ok: 0, failed: 0 }))
  for (const run of runs) {
    const counted = countedAs(run)
    const hour = hours[10]
    if (hour !== undefined && counted !== null) hour[counted] += 1
  }
  return listDataRuns.success.body.parse({ day: '2026-11-02', runs, hours })
}
