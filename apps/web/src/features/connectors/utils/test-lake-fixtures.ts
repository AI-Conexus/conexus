import type { LakeCopyState } from '@conexus/contracts'
import { LakeRun, LakeTablesOfConnection } from '@conexus/contracts'
import type { Table } from './lake-pick.ts'

/** The lake of a connection with no tables to copy: what every other system answers. */
export const NO_LAKE = LakeTablesOfConnection.parse({
  lake: { kind: 'UNAVAILABLE', reason: 'NO_TABLES' },
  interval: null,
  startDate: null,
  fullRead: null,
  nextFull: null,
  next: null,
  saved: { tables: [], interval: null, startDate: null, fullRead: null },
  dictionary: null,
  tables: [],
  lastRun: null,
})

/** The lake of a Sankhya on SQL Server, with the reason its connector declares. */
export const NOT_SERVED = LakeTablesOfConnection.shape.lake.parse({
  kind: 'NOT_SERVED',
  reason: {
    'pt-BR': 'Este Sankhya roda em SQL Server; a cópia lê só Oracle 12c ou mais novo.',
    en: 'This Sankhya runs on SQL Server; the copy reads only Oracle 12c or later.',
  },
})

/** The whole notice, as a person reads it. */
export const NOT_SERVED_PT =
  'A cópia para o lake ainda não serve a esta ligação. Este Sankhya roda em SQL Server; a cópia lê só Oracle 12c ou mais novo. As leituras ao vivo não mudam.'
export const NOT_SERVED_EN =
  'The lake copy does not serve this connection yet. This Sankhya runs on SQL Server; the copy reads only Oracle 12c or later. Live reads do not change.'

/** One table of the Sankhya's kit, not marked yet, with the name the Hub suggests. */
function declared({
  label,
  en,
  ...fields
}: Record<string, unknown> & { source: string; label: string; en: string }): Table {
  return LakeTablesOfConnection.shape.tables.element.parse({
    label: { 'pt-BR': label, en },
    description: { 'pt-BR': `O que guarda ${label}.`, en: `What ${en} holds.` },
    group: 'vendas',
    mode: { kind: 'CHANGED', column: 'DTALTER', registry: false },
    dictionary: { kind: 'FOUND', columns: 12 },
    limited: true,
    comesWith: null,
    copy: { kind: 'UNMARKED', suggested: `sankhya__${fields.source.toLowerCase()}` },
    ...fields,
  })
}

/** Four tables: two the date limits (a change column and a window), a register and a whole one. */
export const TABLES: Table[] = [
  declared({ source: 'TGFCAB', label: 'Notas e pedidos', en: 'Invoices and orders' }),
  declared({
    source: 'TGFITE',
    label: 'Itens das notas',
    en: 'Invoice items',
    mode: { kind: 'WINDOW', column: 'DTNEG' },
  }),
  declared({
    source: 'TGFPAR',
    label: 'Parceiros',
    en: 'Partners',
    mode: { kind: 'CHANGED', column: 'DTALTER', registry: true },
    limited: false,
  }),
  declared({
    source: 'TGFNFE',
    label: 'Dados da NF-e',
    en: 'NF-e data',
    group: 'financeiro',
    mode: { kind: 'FULL' },
    limited: false,
  }),
]

export const RUNNING_ROUND = LakeRun.parse({
  id: '00000000-0000-4000-8000-0000000000a1',
  startedAt: '2026-11-24T10:00:00.000Z',
  whole: false,
  attempt: 1,
  outcome: 'RUNNING',
  stopping: false,
  progress: null,
})

const COMPLETE_ROUND = LakeRun.parse({
  id: '00000000-0000-4000-8000-0000000000a2',
  startedAt: '2026-11-24T10:00:00.000Z',
  endedAt: '2026-11-24T10:05:00.000Z',
  whole: false,
  attempt: 1,
  outcome: 'COMPLETE',
  read: 10,
  written: 10,
  machine: null,
})

/** `view` as the Hub answers it: `saved` is what its own fields say was set. */
export function asSaved(view: Record<string, unknown>): LakeTablesOfConnection {
  const { interval, startDate, fullRead, tables } = LakeTablesOfConnection.omit({
    saved: true,
  }).parse(view)
  const marked = tables.flatMap(({ source, copy }) =>
    copy.kind === 'MARKED' ? [{ source, name: copy.name }] : [],
  )
  const saved = { interval, startDate, fullRead, tables: marked }
  return LakeTablesOfConnection.parse({ ...view, saved })
}

/** A lake ready to take a copy, with the four tables unmarked. */
export function readyLake(fields: Partial<LakeTablesOfConnection> = {}): LakeTablesOfConnection {
  return asSaved({
    lake: { kind: 'READY' },
    interval: null,
    startDate: null,
    fullRead: null,
    nextFull: null,
    next: null,
    dictionary: { readAt: DICTIONARY_READ, reading: false },
    tables: TABLES,
    lastRun: null,
    ...fields,
  })
}

/** A Saturday, 09:30 in São Paulo. */
const DICTIONARY_READ = '2026-11-07T12:30:00.000Z'

/** A Sunday, 03:07 in São Paulo. */
const NEXT_FULL = '2026-12-13T06:07:00.000Z'

/** A lake that copies the named sources, each under its suggested name, last round complete. */
export function copiedLake(
  sources: readonly string[],
  fields: Partial<LakeTablesOfConnection> = {},
): LakeTablesOfConnection {
  return readyLake({
    interval: '24h',
    fullRead: 'WEEKLY',
    nextFull: NEXT_FULL,
    next: null,
    lastRun: COMPLETE_ROUND,
    tables: TABLES.map((table) =>
      sources.includes(table.source) && table.copy.kind === 'UNMARKED'
        ? {
            ...table,
            copy: {
              kind: 'MARKED',
              name: table.copy.suggested,
              lastRun: COMPLETE_ROUND,
              firstLoad: false,
            },
          }
        : table,
    ),
    ...fields,
  })
}

export type LakeView = { lake: LakeTablesOfConnection; linkAddress?: string }

export function stopOpenRound(view: LakeView): boolean {
  const round = view.lake.lastRun
  if (round?.outcome !== 'RUNNING') return false
  const lastRun = { ...round, stopping: true }
  view.lake = LakeTablesOfConnection.parse({ ...view.lake, lastRun })
  return true
}

/** What a PUT does to the lake the Hub holds: the parts it names; a table added opens a round. */
export function applied(view: LakeView, { set }: { set: Partial<LakeCopyState> }): void {
  const names = set.tables && new Map(set.tables.map((one) => [one.source, one.name]))
  const added = view.lake.tables.some(
    (one) => one.copy.kind === 'UNMARKED' && names?.has(one.source),
  )
  const interval = set.interval ?? view.lake.interval ?? '24h'
  const fullRead = set.fullRead ?? view.lake.fullRead ?? 'WEEKLY'
  view.lake = asSaved({
    ...view.lake,
    interval,
    startDate: set.startDate === undefined ? view.lake.startDate : set.startDate,
    fullRead,
    nextFull: fullRead === 'WEEKLY' && interval !== 'MANUAL' ? NEXT_FULL : null,
    next: null,
    lastRun: added ? RUNNING_ROUND : view.lake.lastRun,
    tables: view.lake.tables.map((one) => {
      if (names === undefined) return one
      const name = names.get(one.source)
      if (name === undefined) {
        return {
          ...one,
          copy: { kind: 'UNMARKED', suggested: `sankhya__${one.source.toLowerCase()}` },
        }
      }
      return one.copy.kind === 'MARKED'
        ? one
        : { ...one, copy: { kind: 'MARKED', name, lastRun: null, firstLoad: true } }
    }),
  })
}

/** The lake the Hub holds, which a write of the copy changes in the view it came from. */
export function lakeOf(view: { lake?: LakeView['lake']; linkAddress?: string }): LakeView {
  view.lake ??= NO_LAKE
  return {
    get lake() {
      return view.lake ?? NO_LAKE
    },
    set lake(next) {
      view.lake = next
    },
    linkAddress: view.linkAddress,
  }
}
