import type { CompanyLake } from '@conexus/contracts'
import { getClientLake } from '@conexus/contracts'
import type { Replies } from './layout-harness.ts'
import { failure, ok } from './layout-harness.ts'
import type { State } from './sweep-kit.ts'
import { waitFor } from './sweep-kit.ts'
import { COMPANY_ID, central } from './sweep-replies.ts'

const COMPANY = `/operations/clients/${COMPANY_ID}`
const LAKE = `GET /api/clients/${COMPANY_ID}/lake`
const AT = '2026-11-22T10:42:00.000-03:00'

/** The active company with its lake in `lake`'s state. */
function withLake(lake: CompanyLake): Replies {
  return { ...central('ACTIVE'), [LAKE]: ok(getClientLake, { lake }) }
}

const READY = {
  state: 'READY',
  bucket: 'conexus-k3x9a0b1c2d3',
  region: 'us-east-2',
  readyAt: AT,
  outdated: false,
} as const

/** The "Lago de dados" block in each of its states, its read refused, and the confirmation (card criterion 66). */
export const LAKE_STATES: State[] = [
  {
    name: 'lago, sem lago',
    path: COMPANY,
    replies: withLake({ state: 'NONE' }),
    settle: (p) => waitFor(p, 'Esta empresa ainda não tem lake.'),
  },
  {
    name: 'lago, criando',
    path: COMPANY,
    replies: withLake({ state: 'CREATING', since: AT }),
    settle: (p) => waitFor(p, 'Criando o lake…'),
  },
  {
    name: 'lago, pronto',
    path: COMPANY,
    replies: withLake(READY),
    settle: (p) => waitFor(p, /está em us-east-2 desde/),
  },
  {
    name: 'lago, pronto de receita anterior',
    path: COMPANY,
    replies: withLake({ ...READY, outdated: true }),
    settle: (p) => waitFor(p, /Este lake é de uma receita anterior\./),
  },
  {
    name: 'lago, não deu para criar',
    path: COMPANY,
    replies: withLake({ state: 'FAILED', code: 'LAKE_CREATE_FAILED', at: AT }),
    settle: (p) => waitFor(p, 'Não deu para criar o lake. A AWS desfez o que tinha começado.'),
  },
  {
    name: 'lago, apagando',
    path: COMPANY,
    replies: withLake({ state: 'DELETING', since: AT }),
    settle: (p) => waitFor(p, 'Apagando o lake…'),
  },
  {
    name: 'lago, não deu para apagar',
    path: COMPANY,
    replies: withLake({ state: 'DELETE_FAILED', at: AT }),
    settle: (p) => waitFor(p, 'Não deu para apagar o lake.'),
  },
  {
    name: 'lago, a leitura falhou',
    path: COMPANY,
    replies: { ...central('ACTIVE'), [LAKE]: failure('DATABASE_UNAVAILABLE') },
    settle: (p) => waitFor(p, 'Não deu para ler o lake agora.'),
  },
  {
    name: 'lago, criar recusado',
    path: COMPANY,
    replies: {
      ...withLake({ state: 'NONE' }),
      [`POST /api/clients/${COMPANY_ID}/lake`]: failure('LAKE_BUSY'),
    },
    settle: async (page) => {
      await page.getByRole('button', { name: 'Criar o lake' }).click()
      await waitFor(page, 'O lake está mudando agora. Espere terminar.')
    },
  },
  {
    name: 'lago, a confirmação de apagar',
    path: COMPANY,
    replies: withLake(READY),
    settle: async (page) => {
      await page.getByRole('button', { name: 'Apagar o lake' }).click()
      await page.getByRole('alertdialog').waitFor()
    },
  },
]
