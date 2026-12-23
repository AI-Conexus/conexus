import type { LakeRun } from '@conexus/hub-api'
import { COMPANY } from './src/platform/fixtures.ts'
import type { State } from './sweep-kit.ts'
import { waitFor } from './sweep-kit.ts'
import { OWNER } from './sweep-replies.ts'
import { dayReplies, OK_RUNS } from './sweep-runs-states.ts'
import { DONE, FELL, SHOP, sourceReplies } from './sweep-source-fixtures.ts'

const PAGE = `/${COMPANY.nickname}/data/sources`

function replies(lastRun: LakeRun) {
  return { ...OWNER, ...dayReplies(OK_RUNS, 0), ...sourceReplies(lastRun) }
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
    replies: replies(FELL),
    settle: (page) => waitFor(page, 'Abrir em Integrações'),
  },
]
