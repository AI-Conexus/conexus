import { listDataGrants, listTeams } from '@conexus/contracts'
import { fireEvent, screen, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../lib/fixtures.ts'
import { hubServer } from '../../../lib/test-hub.tsx'
import {
  bound,
  built,
  listOf,
  notas,
  openTreatment,
  venda,
} from '../../transformation/test-hub.tsx'
import { LIST, lakeTable, openData } from '../test-hub.tsx'

// The header of a treated table, as the capture draws it: Abrir o tratamento beside Consultar,
// to the treatment of an Ouro table or the list a Prata table's batch lives on, and Gerada por
// naming the treatment, its version and what it reads.
const server = hubServer()
const BASE = `*/api/companies/${COMPANY.id}`
const ROWS = {
  kind: 'ROWS' as const,
  columns: [{ name: 'NUNOTA', type: 'bigint' }],
  rows: [['1']],
  more: false,
  copiedAt: null,
}

function reads() {
  server.use(
    http.get(`${BASE}/teams`, () => HttpResponse.json(listTeams.success.body.parse({ teams: [] }))),
    http.get(`${BASE}/data-grants`, () =>
      HttpResponse.json(listDataGrants.success.body.parse({ targets: [], apps: [] })),
    ),
  )
}

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

async function generatedBy(page: ReturnType<typeof within>) {
  fireEvent.click(await page.findByRole('button', { name: 'Detalhes da tabela' }))
  const details = within(await page.findByRole('region', { name: 'Detalhes' }))
  return details.getByText('Gerada por').nextElementSibling?.textContent
}

test.each([
  {
    layer: 'Prata',
    path: `${LIST}/silver/sankhya__notas`,
    table: notas({ lastRun: built(), rows: 3 }),
    opens: `${LIST}/treatments#sankhya__notas`,
    said: 'Do Bronze à Prata · lê bronze.sankhya__notas',
  },
  {
    layer: 'Ouro',
    path: `${LIST}/gold/venda`,
    table: venda({ active: bound(), lastRun: built(), rows: 3 }),
    opens: `${LIST}/treatments/venda`,
    said: 'venda v1 · lê bronze.sankhya__notas',
  },
])(
  'a tabela tratada ($layer) abre o seu tratamento ao lado de Consultar e diz quem a gera',
  async (one) => {
    reads()
    openTreatment(server, {
      path: one.path,
      rows: ROWS,
      view: { list: listOf({ tables: [one.table] }) },
    })
    const page = await main()

    const open = await page.findByRole('link', { name: 'Abrir o tratamento' })
    expect(open.getAttribute('href')).toBe(one.opens)
    expect(open.nextElementSibling?.textContent).toBe('Consultar')
    // The state line: the layer's circle and name, then the state's dot and word.
    const state = page.getByText(
      (_, node) =>
        node?.tagName === 'P' && node.textContent?.startsWith(`${one.layer}Em dia`) === true,
    )
    expect(state.querySelector('svg')).toBeTruthy()
    const dot = state.querySelector('[data-slot="state-dot"]')
    expect(dot?.getAttribute('data-tone')).toBe('success')
    expect(dot?.nextSibling?.textContent).toMatch(/^Em dia/)
    expect(await generatedBy(page)).toBe(one.said)
  },
)

test('uma tabela do Bronze não tem tratamento: Consultar sem Abrir o tratamento', async () => {
  openData(server, { tables: [lakeTable()], rows: ROWS }, `${LIST}/bronze/sankhya__notas`)
  const page = await main()
  expect(await page.findByRole('link', { name: 'Consultar' })).toBeTruthy()
  expect(page.queryByRole('link', { name: 'Abrir o tratamento' })).toBeNull()
})
