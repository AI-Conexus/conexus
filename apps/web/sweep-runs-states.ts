import { getDataRunLog, listDataRuns } from '@conexus/contracts'
import type { z } from 'zod'
import { ok } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import type { State } from './sweep-kit.ts'
import { waitFor } from './sweep-kit.ts'
import { OWNER } from './sweep-replies.ts'
import { FELL, sourceReplies } from './sweep-source-fixtures.ts'

const API = `/api/companies/${COMPANY.id}`
const PAGE = `/${COMPANY.nickname}/data/runs`
const CONNECTION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const FELL_ID = '99999999-9999-4999-8999-000000000001'

type Answer = z.input<(typeof listDataRuns)['success']['body']>
type Run = Answer['runs'][number]

function at(hour: number, minute: number, second = 0) {
  return new Date(Date.UTC(2026, 10, 2, hour + 3, minute, second)).toISOString()
}

/** A copy of the capture's source that fell at 08:40, or one that wrote its rows. */
function copy(fell: boolean, hour: number, minute: number): Run {
  const run = {
    id: fell ? FELL_ID : '99999999-9999-4999-8999-000000000002',
    startedAt: at(hour, minute),
    endedAt: at(hour, minute, 3),
    whole: false,
    attempt: 1,
    read: fell ? 0 : 118402,
    written: fell ? 0 : 118402,
    machine: {
      allocated: { vcpu: 1, memoryMib: 512 },
      peak: { vcpu: 0.1, memoryMib: 41 },
      everySeconds: 5,
      samples: [],
    },
    stopping: false,
    stoppedBy: null,
    hiddenTable: false,
    changedColumn: null,
  }
  return {
    kind: 'copy',
    connection: { id: CONNECTION, name: 'WhatsApp da loja', connector: 'sankhya' },
    interval: '24h',
    requestedBy: null,
    run: fell
      ? {
          ...run,
          outcome: 'ERROR',
          retryAt: null,
          code: 'COPY_SOURCE_UNREACHABLE',
          failedTable: null,
          system: null,
        }
      : { ...run, outcome: 'COMPLETE' },
  }
}

/** A treatment that built one table after a copy. */
function treatment(name: string, hour: number, minute: number, seconds: number): Run {
  const at5 = at(hour, minute, seconds)
  return {
    kind: 'treatment',
    id: `99999999-9999-4999-8999-11111${[hour, minute].map((n) => String(n).padStart(2, '0')).join('')}${String(seconds).padStart(3, '0')}`,
    cause: 'COPY',
    run: { state: 'DONE', at: at5 },
    startedAt: at(hour, minute),
    requestedBy: null,
    measure: null,
    models: [{ name, layer: 'gold', version: 2, result: { status: 'BUILT', rows: 2, at: at5 } }],
  }
}

export const OK_RUNS = [
  treatment('margem_por_produto', 9, 12, 9),
  treatment('vendas_do_dia', 9, 12, 6),
  treatment('tratar_clientes', 9, 11, 11),
  treatment('tratar_estoque', 9, 11, 4),
  treatment('tratar_itens_venda', 9, 11, 51),
  treatment('tratar_vendas', 9, 11, 42),
  copy(false, 9, 10),
  treatment('horas_por_pessoa', 9, 2, 2),
  treatment('tratar_escala', 9, 1, 6),
  treatment('margem_por_produto', 8, 57, 9),
]

/** The hours as the captures draw them: three green ones, the last with its failure, and now. */
function hours(failed: number) {
  return Array.from({ length: 24 }, (_, hour) => ({
    ok: { 6: 36, 7: 36, 8: 45, 9: 12 }[hour] ?? 0,
    failed: hour === 8 ? failed : 0,
  }))
}

const LOG = ok(getDataRunLog, {
  kind: 'LINES',
  lines: [
    { at: at(8, 40), code: 'PUBLISHED', fields: {} },
    { at: at(8, 40, 2), code: 'REACH_REFUSED', fields: {} },
  ],
})

/** The day's runs as `listDataRuns` answers them. */
export function dayReplies(runs: Run[], failed: number) {
  return {
    [`GET ${API}/data-runs`]: ok(listDataRuns, {
      day: '2026-11-02',
      runs,
      hours: runs.length === 0 ? hours(0).map(() => ({ ok: 0, failed: 0 })) : hours(failed),
    }),
  }
}

function runsReplies(runs: Run[], failed: number) {
  return {
    ...OWNER,
    ...dayReplies(runs, failed),
    [`GET ${API}/data-runs/copy/${FELL_ID}/log`]: LOG,
  }
}

export const RUNS_STATES: readonly State[] = [
  {
    name: 'Dados, as execuções com uma que caiu',
    path: PAGE,
    replies: { ...runsReplies([copy(true, 8, 40), ...OK_RUNS], 1), ...sourceReplies(FELL) },
    settle: (page) => waitFor(page, 'Precisa de você'),
  },
  {
    name: 'Dados, as execuções que deram certo',
    path: PAGE,
    replies: {
      ...runsReplies(OK_RUNS, 0),
      [`GET ${API}/data-runs/treatment/99999999-9999-4999-8999-111110912009/log`]: ok(
        getDataRunLog,
        { kind: 'UNAVAILABLE' },
      ),
    },
    settle: (page) => waitFor(page, 'vendas_do_dia'),
  },
  {
    name: 'Dados, nenhuma execução hoje',
    path: PAGE,
    replies: runsReplies([], 0),
    settle: (page) => waitFor(page, 'Nada rodou ainda'),
  },
]
