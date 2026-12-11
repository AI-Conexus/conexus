import type { LakeRun } from '@conexus/hub-api'
import { count } from '../../../platform/dates.ts'
import { i18n } from '../../../platform/i18n.ts'
import { attemptText } from '../../connectors/utils/lake-run-sentences.ts'

/** What a cell with nothing to say shows, in both languages. */
export const NO_VALUE = '—'

/** A system's header in the list: its name, the connections' names (not one that repeats the system's) and how many tables it has. */
export function systemText(system: string, accounts: readonly string[], tables: number): string {
  const counted = tables === 0 ? [] : [i18n.t('copies:tables', { count: tables })]
  const named = accounts.filter((account) => account !== system)
  return [system, named.join(', '), ...counted].filter((part) => part !== '').join(' · ')
}
/** A connection's header in the list: its name, where its tables live, how many there are and then what it has to say: its state when it is not working, its open round. */
export function lakeGroupText(
  connection: string,
  tables: number,
  ...said: readonly (string | null)[]
): string {
  const counted = tables === 0 ? [] : [i18n.t('copies:tables', { count: tables })]
  return [lakeOfText(connection), ...counted, ...said.filter((part) => part !== null)].join(' · ')
}

/** What a table's page says it belongs to: the connection that copies it, in the lake. */
export function lakeOfText(connection: string): string {
  return i18n.t('copies:lakeOf', { connection })
}

export function appsColumns() {
  return [
    i18n.t('copies:list.table'),
    i18n.t('copies:apps.version'),
    i18n.t('copies:list.rows'),
  ] as const
}

/** The version an app's tables belong to: the published one, or the one still being built. */
export function versionText(version: {
  publishedVersion: number | null
  appVersion: number
}): string {
  return version.publishedVersion !== null
    ? i18n.t('copies:version.published', { version: version.publishedVersion })
    : i18n.t('copies:version.building', { version: version.appVersion })
}

export function lakeListColumns() {
  return [
    i18n.t('copies:list.table'),
    i18n.t('copies:list.updated'),
    i18n.t('copies:list.rows'),
    i18n.t('copies:list.interval'),
  ] as const
}

export function runColumns() {
  return [
    i18n.t('copies:runs.start'),
    i18n.t('copies:runs.kind'),
    i18n.t('copies:runs.rowsRead'),
    i18n.t('copies:runs.length'),
    i18n.t('copies:runs.result'),
  ] as const
}

export function columnColumns() {
  return [
    i18n.t('copies:columns.column'),
    i18n.t('copies:columns.type'),
    i18n.t('copies:columns.description'),
  ] as const
}

const TABLE_TABS = {
  overview: 'copies:tabs.overview',
  columns: 'copies:tabs.columns',
  runs: 'copies:tabs.runs',
  details: 'copies:tabs.details',
} as const

export function tableTabName(tab: keyof typeof TABLE_TABS): string {
  return i18n.t(TABLE_TABS[tab])
}

type Ended = Exclude<LakeRun, { outcome: 'RUNNING' }>

/** What a round read, said by how it read; only a round that ended complete says "Completa". */
export function runKindText(run: Ended): string {
  const tried = attemptText(run.attempt)
  const kind = i18n.t(
    run.outcome === 'COMPLETE'
      ? run.whole
        ? 'copies:kind.completeWhole'
        : 'copies:kind.completeChanged'
      : run.whole
        ? 'copies:kind.whole'
        : 'copies:kind.changed',
  )
  return tried === null ? kind : `${kind} · ${tried}`
}

export function retryNextText(when: string): string {
  return i18n.t('copies:retryNext', { when })
}

/** Whether the system of the company answered in the failure: the answer of the Hub's or the AWS's own codes is not the system's to say. */
export function systemAnswered(code: Extract<LakeRun, { outcome: 'ERROR' }>['code']): boolean {
  return code.startsWith('COPY_SOURCE_')
}

export function columnsCountText(columns: number): string {
  return i18n.t('copies:columnsCount', { count: columns })
}

const ONE_DECIMAL = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

const MIB_PER_GB = 1024

function percent(peak: number, allocated: number): number {
  return Math.round((peak / allocated) * 100)
}

type Machine = {
  allocated: { vcpu: number; memoryMib: number }
  peak: { vcpu: number; memoryMib: number }
}

/** The machine the round asked for: "1 vCPU · 2 GB". */
export function machineSizeText(machine: Machine): string {
  return i18n.t('copies:machine.sizeValue', {
    cpu: count(machine.allocated.vcpu),
    memory: count(machine.allocated.memoryMib / MIB_PER_GB),
  })
}

/** The memory peak and its share of the machine's: "771 MB · 38% de 2 GB". */
export function memoryPeakText(machine: Machine): string {
  const { allocated, peak } = machine
  return i18n.t('copies:machine.memoryValue', {
    peak: count(peak.memoryMib),
    share: percent(peak.memoryMib, allocated.memoryMib),
    size: count(allocated.memoryMib / MIB_PER_GB),
  })
}

/** The CPU peak and its share of the machine's: "1,0 vCPU · 100%". */
export function cpuPeakText(machine: Machine): string {
  const { allocated, peak } = machine
  return i18n.t('copies:machine.cpuValue', {
    peak: ONE_DECIMAL.format(peak.vcpu),
    share: percent(peak.vcpu, allocated.vcpu),
  })
}

/** With no count when the person is not told how many tables the round carried. */
export function wholeRoundText(tables: number | null): string {
  if (tables === null) return i18n.t('copies:round.unknown')
  return i18n.t('copies:round.tables', { count: tables })
}

export function lakeTablesNoteText(tables: number): string {
  return i18n.t('copies:tablesInLake', { count: tables })
}
