import type { LakeCatalogTable, LakeLayer, LakeRun, ModelRunView } from '@conexus/contracts'
import { clockOf, lengthText, whenOf } from './dates.ts'
import { i18n } from './i18n.ts'

export type TableFreshness =
  | { kind: 'bronze'; lastRun: LakeRun | null }
  | {
      kind: 'silver' | 'gold'
      lastRun: Pick<ModelRunView, 'status' | 'at'> | null
      lastBuiltAt: string | null
    }

/** A table of the catalog as the freshness sentences read it. */
export function freshnessOf(table: LakeCatalogTable): TableFreshness {
  const { freshness, layer } = table
  if (layer === 'bronze') {
    return { kind: layer, lastRun: freshness.kind === 'COPY' ? freshness.run : null }
  }
  if (freshness.kind !== 'BUILD') return { kind: layer, lastRun: null, lastBuiltAt: null }
  const { state: status, at, builtAt: lastBuiltAt } = freshness
  return { kind: layer, lastRun: { status, at }, lastBuiltAt }
}

type FreshnessState =
  | { kind: 'current'; at: string }
  | { kind: 'failed'; at: string; retryAt: string | null }
  | { kind: 'running'; stopping: boolean }
  | { kind: 'stopped'; at: string; by: string | null }
  | { kind: 'held'; at: string | null }
  | { kind: 'skipped' }
  | { kind: 'never' }

function stateOf(table: TableFreshness): FreshnessState {
  if (table.lastRun === null) return { kind: 'never' }
  if (table.kind === 'bronze') {
    const run = table.lastRun
    switch (run.outcome) {
      case 'COMPLETE':
        return { kind: 'current', at: run.endedAt }
      case 'ERROR':
        return { kind: 'failed', at: run.endedAt, retryAt: run.retryAt }
      case 'RUNNING':
        return { kind: 'running', stopping: run.stopping }
      case 'INTERRUPTED':
        return { kind: 'stopped', at: run.endedAt, by: run.stoppedBy?.name ?? null }
    }
  }
  const run = table.lastRun
  switch (run.status) {
    case 'BUILT':
      return { kind: 'current', at: run.at }
    case 'FAILED':
      return { kind: 'failed', at: run.at, retryAt: null }
    case 'HELD':
      return { kind: 'held', at: table.lastBuiltAt }
    case 'SKIPPED':
      return { kind: 'skipped' }
  }
}

function ageOf(instant: string, now: number): string {
  return lengthText(instant, new Date(now).toISOString())
}

function currentText(at: string, now: number): string {
  return i18n.t('copies:freshness.current', { age: ageOf(at, now) })
}

/** What a table no run has written says: no copy yet in the Bronze, not treated yet above it. */
export function neverText(layer: LakeLayer): string {
  return i18n.t(
    layer === 'bronze' ? 'copies:freshness.neverCopy' : 'copies:freshness.neverTreatment',
  )
}

export function freshnessText(table: TableFreshness, now = Date.now()): string {
  const state = stateOf(table)
  switch (state.kind) {
    case 'current':
      return currentText(state.at, now)
    case 'failed': {
      const failed = i18n.t('copies:freshness.failed', whenOf(state.at))
      return state.retryAt === null
        ? failed
        : `${failed}${i18n.t('copies:freshness.retry', { clock: clockOf(state.retryAt) })}`
    }
    case 'running':
      return i18n.t(state.stopping ? 'copies:freshness.stopping' : 'copies:freshness.running')
    case 'stopped': {
      const stopped = i18n.t('copies:freshness.stopped', { clock: clockOf(state.at) })
      return state.by === null
        ? stopped
        : `${stopped}${i18n.t('copies:freshness.stoppedBy', { name: state.by })}`
    }
    case 'held':
      return state.at === null
        ? i18n.t('copies:freshness.held')
        : i18n.t('copies:freshness.heldAt', { clock: clockOf(state.at) })
    case 'skipped':
      return i18n.t('copies:freshness.skipped')
    case 'never':
      return neverText(table.kind)
  }
}

function newest(items: readonly { at: string }[]): { at: string } | undefined {
  return items.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
}

/** A treatment list's "Última": the hour of a run that wrote the table, else what the run left, in words. */
export function lastText(table: TableFreshness): string {
  const state = stateOf(table)
  return state.kind === 'current' ? clockOf(state.at) : freshnessText(table)
}

/** The tone that goes with what "Última" says, so the state reads before the words. */
export function lastTone(table: TableFreshness): 'success' | 'warning' | 'danger' | 'neutral' {
  const { kind } = stateOf(table)
  if (kind === 'current') return 'success'
  if (kind === 'failed') return 'danger'
  return kind === 'held' || kind === 'stopped' || kind === 'skipped' ? 'warning' : 'neutral'
}

type LayerFreshness = {
  /** How many tables the last run wrote. */
  current: number
  state: string
  write: string | null
  tone: 'success' | 'warning' | 'danger' | 'neutral'
}

/** How long a successful copy keeps its system "em dia" (R1 of the server study). */
const SYSTEM_CURRENT_MS = 86_400_000

/** How many systems have a table whose last copy succeeded within the last 24 hours. */
export function systemsCurrent(tables: readonly LakeCatalogTable[], now = Date.now()): number {
  return new Set(
    tables.flatMap(({ connection, freshness }) =>
      connection !== null &&
      freshness.kind === 'COPY' &&
      freshness.run.outcome === 'COMPLETE' &&
      now - Date.parse(freshness.run.endedAt) < SYSTEM_CURRENT_MS
        ? [connection.id]
        : [],
    ),
  ).size
}

export function layerFreshness(
  layer: LakeLayer,
  tables: readonly TableFreshness[],
  now = Date.now(),
): LayerFreshness {
  const never =
    layer === 'bronze' ? 'copies:freshness.neverCopy' : 'copies:freshness.neverTreatment'
  if (tables.length === 0)
    return { state: i18n.t('copies:freshness.noTable'), write: null, tone: 'neutral', current: 0 }
  if (tables.every((table) => table.lastRun === null))
    return { state: i18n.t(never), write: null, tone: 'neutral', current: 0 }

  const states = tables.map(stateOf)
  const current = states.filter((state) => state.kind === 'current').length
  const latest = newest(states.flatMap((state) => (state.kind === 'current' ? [state] : [])))
  const write =
    latest === undefined
      ? null
      : i18n.t('copies:freshness.written', {
          clock: clockOf(latest.at),
          age: ageOf(latest.at, now),
        })
  function warn(state: string): LayerFreshness {
    return { state, write, tone: 'warning', current }
  }
  const failed = newest(states.flatMap((state) => (state.kind === 'failed' ? [state] : [])))
  if (failed !== undefined) {
    return {
      state: i18n.t('copies:freshness.layerFailed', {
        count: states.filter((state) => state.kind === 'failed').length,
        ...whenOf(failed.at),
      }),
      write,
      tone: 'danger',
      current,
    }
  }
  const held = states.filter((state) => state.kind === 'held').length
  if (held > 0) return warn(i18n.t('copies:freshness.layerHeld', { count: held }))
  const stopped = states.filter((state) => state.kind === 'stopped').length
  if (stopped > 0) return warn(i18n.t('copies:freshness.layerStopped', { count: stopped }))
  const skipped = states.filter((state) => state.kind === 'skipped').length
  if (skipped > 0) return warn(i18n.t('copies:freshness.layerSkipped', { count: skipped }))
  if (states.some((state) => state.kind === 'running')) {
    const stopping = states.some((state) => state.kind === 'running' && state.stopping)
    return warn(i18n.t(stopping ? 'copies:freshness.stopping' : 'copies:freshness.running'))
  }
  const done = states.filter((state) => state.kind !== 'never').length
  if (done < states.length) {
    const part = layer === 'bronze' ? 'copies:freshness.partCopied' : 'copies:freshness.partTreated'
    return { state: i18n.t(part, { done, total: states.length }), write, tone: 'neutral', current }
  }
  return { state: i18n.t('copies:freshness.allCurrent'), write, tone: 'success', current }
}
