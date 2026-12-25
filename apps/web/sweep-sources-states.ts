import { getDataRunLog, LakeRun, listDataRuns } from '@conexus/hub-api'
import { ok } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import type { State } from './sweep-kit.ts'
import { waitFor } from './sweep-kit.ts'
import { OWNER } from './sweep-replies.ts'
import { dayReplies, OK_RUNS } from './sweep-runs-states.ts'
import { DONE, FELL, SHOP, sourceReplies } from './sweep-source-fixtures.ts'

const PAGE = `/${COMPANY.nickname}/data/sources`
const API = `/api/companies/${COMPANY.id}`

/** The hours of a capture's day, in São Paulo. */
function at(hour: number, minute: number) {
  return new Date(Date.UTC(2026, 10, 2, hour + 3, minute)).toISOString()
}

export const SOURCE_RUN_IDS = [
  '99999999-9999-4999-8999-000000000011',
  '99999999-9999-4999-8999-000000000012',
  '99999999-9999-4999-8999-000000000013',
] as const

/** A copy of the source at an hour, as `run` ended it. */
function copied(id: string, run: LakeRun, hour: number, minute: number) {
  return {
    kind: 'copy' as const,
    connection: { id: SHOP.id, name: SHOP.name, connector: SHOP.connector },
    interval: '24h' as const,
    requestedBy: null,
    run: { ...run, id, startedAt: at(hour, minute), endedAt: at(hour, minute) },
  }
}

/** The source's day: the last copy as `lastRun` ended it, over two that brought rows. */
function day(lastRun: LakeRun) {
  const [latest, before, first] = SOURCE_RUN_IDS
  const runs = [
    copied(latest, lastRun, 8, 40),
    copied(before, LakeRun.parse({ ...DONE, written: 18 }), 8, 0),
    copied(first, LakeRun.parse({ ...DONE, written: 36 }), 6, 0),
  ]
  const hours = Array.from({ length: 24 }, () => ({ ok: 0, failed: 0 }))
  return {
    [`GET ${API}/data-runs`]: ok(listDataRuns, { day: '2026-11-02', runs, hours }),
    ...Object.fromEntries(
      SOURCE_RUN_IDS.map((id) => [
        `GET ${API}/data-runs/copy/${id}/log`,
        ok(getDataRunLog, { kind: 'UNAVAILABLE' }),
      ]),
    ),
  }
}

function replies(lastRun: LakeRun) {
  return { ...OWNER, ...dayReplies(OK_RUNS, 0), ...sourceReplies(lastRun) }
}

export function sourcePageReplies(lastRun: LakeRun) {
  return { ...OWNER, ...day(lastRun), ...sourceReplies(lastRun) }
}

export const SOURCES_STATES: readonly State[] = [
  {
    name: 'Dados, as fontes com uma que caiu',
    path: PAGE,
    replies: replies(FELL),
    settle: (page) => waitFor(page, 'WhatsApp da loja'),
  },
  {
    name: 'Dados, as fontes em dia',
    path: PAGE,
    replies: replies(DONE),
    settle: (page) => waitFor(page, 'WhatsApp da loja'),
  },
  {
    name: 'Dados, a fonte que caiu',
    path: `${PAGE}/${SHOP.slug}`,
    replies: sourcePageReplies(FELL),
    settle: (page) => waitFor(page, 'Caiu · ainda parado'),
  },
  {
    name: 'Dados, a fonte em dia',
    path: `${PAGE}/${SHOP.slug}`,
    replies: sourcePageReplies(DONE),
    settle: (page) => waitFor(page, 'Abrir em Integrações'),
  },
]
