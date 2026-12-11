import { listDataGrants, listLakeFolders } from '@conexus/hub-api'
import { ok } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import type { State } from './sweep-kit.ts'
import { waitFor } from './sweep-kit.ts'
import { withTreatments } from './sweep-treatment-states.ts'

const COMPANY_API = `/api/companies/${COMPANY.id}`
const PAGE = `/companies/${COMPANY.id}/settings/access?tab=resource&layer=silver&folder=vendas`
const NO_LAKE = {
  bronze: { kind: 'NONE' },
  silver: { kind: 'NONE' },
  gold: { kind: 'NONE' },
} as const

/** Prata's folder vendas, which the whole company reads by its mark, and Ouro with no folder. */
function withGrants() {
  return {
    ...withTreatments(),
    [`GET ${COMPANY_API}/lake-layers/gold/folders`]: ok(listLakeFolders, []),
    [`GET ${COMPANY_API}/data-grants`]: ok(listDataGrants, {
      targets: [
        {
          to: { kind: 'COMPANY' },
          connections: [],
          lake: { ...NO_LAKE, silver: { kind: 'FOLDERS', folders: ['vendas'], tables: [] } },
        },
      ],
      apps: [],
    }),
  }
}

/** Acessos by place and its Dar acesso dialog, so the 320 px and focus checks cover them (#2147). */
export const ACCESS_STATES: State[] = [
  {
    name: 'Acessos, quem lê uma pasta da Prata',
    path: PAGE,
    replies: withGrants(),
    settle: (p) => waitFor(p, 'Quem lê Prata › vendas'),
  },
  {
    name: 'Acessos, o diálogo Dar acesso',
    path: PAGE,
    replies: withGrants(),
    settle: async (page) => {
      await waitFor(page, 'Quem lê Prata › vendas')
      await page.getByRole('button', { name: 'Dar acesso' }).click()
      await waitFor(page, 'Um nível só: lê.')
    },
  },
]
