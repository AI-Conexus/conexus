import { listDataGrants, listTeams } from '@conexus/contracts'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { clockOf, dayAndMonth } from '../../../platform/dates.ts'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { built, listOf, notas, openTreatment, venda } from '../../transformation/test-hub.tsx'
import { LIST, lakeRun, lakeTable, openData } from '../test-hub.tsx'

const server = hubServer()
const BASE = `*/api/companies/${COMPANY.id}`
const SILVER = `${LIST}/silver/sankhya__notas`
const BRONZE = `${LIST}/bronze/sankhya__notas`
const GOLD = `${LIST}/gold/venda`

const ROWS = {
  kind: 'ROWS' as const,
  columns: [
    { name: 'pagamento', type: 'varchar' },
    { name: 'valor', type: 'double' },
  ],
  rows: [
    ['pix', '10.5'],
    ['boleto', null],
    ['pix', '7'],
  ],
  more: false,
  copiedAt: '2026-11-02T13:02:00.000Z',
}

const RUNS = [
  {
    run: '55555555-5555-4555-8555-555555555555',
    startedAt: '2026-11-26T17:00:00.000Z',
    result: { status: 'HELD', tests: [], at: '2026-11-26T17:05:00.000Z' },
  },
  {
    run: '66666666-6666-4666-8666-666666666666',
    startedAt: '2026-11-25T17:00:00.000Z',
    result: built(128_402, '2026-11-25T17:05:00.000Z'),
  },
]

function reads() {
  server.use(
    http.get(`${BASE}/teams`, () => HttpResponse.json(listTeams.success.body.parse({ teams: [] }))),
    http.get(`${BASE}/data-grants`, () =>
      HttpResponse.json(listDataGrants.success.body.parse({ targets: [], apps: [] })),
    ),
  )
}

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' }, { timeout: 25_000 })
  return within(screen.getByRole('main'))
}

test('linhas: uma tabela da Prata abre na grade, com cabeçalho, número da linha e nulo', async () => {
  reads()
  openTreatment(server, {
    path: SILVER,
    rows: ROWS,
    treatedRuns: RUNS,
    view: { list: listOf({ tables: [notas({ lastRun: built(), rows: 128_402 })] }) },
  })
  const page = await main()
  const grid = within(
    await page.findByRole('grid', { name: /silver\.sankhya__notas/ }, { timeout: 25_000 }),
  )
  expect(
    grid
      .getAllByRole('columnheader')
      .slice(1)
      .map((one) => one.textContent),
  ).toEqual([expect.stringContaining('pagamento'), expect.stringContaining('valor')])
  expect(grid.getAllByRole('rowheader').map((one) => one.textContent)).toEqual(['1', '2', '3'])
  expect(grid.getByText('nulo')).toBeTruthy()
  expect(page.getByRole('tab', { name: 'Linhas' }).getAttribute('aria-selected')).toBe('true')
}, 30_000)

test('pé da grade: total, mostrando, frescor, escrita e a célula escolhida', async () => {
  reads()
  openTreatment(server, {
    path: SILVER,
    rows: ROWS,
    treatedRuns: RUNS,
    view: {
      list: listOf({
        tables: [
          notas({
            lastRun: { status: 'HELD', tests: [], at: '2026-11-26T17:05:00.000Z' },
            rows: 128_402,
            lastBuiltAt: '2026-11-25T17:05:00.000Z',
          }),
        ],
      }),
    },
  })
  const page = await main()
  expect(await page.findByText(/128\.402 linhas · mostrando 3/)).toBeTruthy()
  expect(page.getAllByText(/Retida na última rodada/).length).toBeGreaterThan(0)
  expect(page.getByRole('link', { name: /Ver mais em Consultas/ })).toBeTruthy()
  const [first] = await page.findAllByRole('gridcell', { name: 'pix' })
  if (first === undefined) throw new Error('the grid has no pix cell')
  fireEvent.click(first)
  expect(await page.findByText('Linha 1 · pagamento = pix')).toBeTruthy()
})

test('abas: as seis, a aba no endereço, Execuções, Linhagem e Permissões da Prata', async () => {
  reads()
  const { history } = openTreatment(server, {
    path: SILVER,
    rows: ROWS,
    treatedRuns: RUNS,
    view: { list: listOf({ tables: [notas({ lastRun: built(), rows: 3 })] }) },
  })
  const page = await main()
  await page.findByRole('grid')
  for (const name of ['Linhas', 'Colunas 2', 'Linhagem', 'Execuções', 'Qualidade', 'Permissões']) {
    expect(page.getByRole('tab', { name })).toBeTruthy()
  }
  fireEvent.click(page.getByRole('tab', { name: 'Execuções' }))
  await waitFor(() => expect(history.location.search).toContain('tab=runs'))
  expect(await page.findByText(/Retida na última rodada/)).toBeTruthy()
  fireEvent.click(page.getByRole('tab', { name: 'Linhagem' }))
  expect(await page.findByText('De onde vem')).toBeTruthy()
  expect(page.getByText('Lida por')).toBeTruthy()
  fireEvent.click(page.getByRole('tab', { name: 'Permissões' }))
  expect(await page.findByText(/Quem lê/)).toBeTruthy()
  expect(page.getByRole('link', { name: 'Dar acesso' })).toBeTruthy()
})

test.each([
  ['da Prata', 'silver', `${SILVER}?tab=runs`],
  ['do Ouro', 'gold', `${GOLD}?tab=runs`],
] as const)(
  'rodada com data: cada rodada %s diz o dia e a hora',
  async (_named, layer, path) => {
    reads()
    openTreatment(server, {
      path,
      rows: ROWS,
      treatedRuns: RUNS,
      treatedRunsLayer: layer,
      view: { list: listOf({ tables: [notas({ lastRun: built(), rows: 3 }), venda()] }) },
    })
    const page = await main()
    for (const { startedAt } of RUNS) {
      expect(await page.findByText(`${dayAndMonth(startedAt)} ${clockOf(startedAt)}`)).toBeTruthy()
    }
  },
  30_000,
)

test('ações: Consultar é o principal; no Bronze Rodar agora só de quem gere cópias', async () => {
  reads()
  openData(server, { tables: [lakeTable()], rows: ROWS }, BRONZE)
  const page = await main()
  await page.findByRole('grid')
  const consultar = page.getByRole('link', { name: 'Consultar' })
  expect(consultar.getAttribute('href')).toContain('table=bronze.sankhya__notas')
  expect(page.getByRole('button', { name: 'Rodar agora' })).toBeTruthy()
  expect(page.queryByRole('button', { name: 'Mover' })).toBeNull()
  expect(page.getByText('Cabeçalho das notas e pedidos')).toBeTruthy()
})

test('ações: tabela caída tem faixa vermelha e Religar como único botão aceso', async () => {
  reads()
  openData(
    server,
    {
      rows: ROWS,
      tables: [
        lakeTable({
          lastRun: lakeRun({
            outcome: 'ERROR',
            code: 'COPY_SOURCE_UNREACHABLE',
            failedTable: 'sankhya__notas',
            system: null,
          }),
        }),
      ],
    },
    BRONZE,
  )
  const page = await main()
  await page.findByRole('grid')
  expect(page.getByRole('alert')).toBeTruthy()
  const religar = page.getByRole('link', { name: 'Copiar de novo' })
  expect(religar.className).toContain('lit')
  expect(page.getByRole('link', { name: 'Consultar' }).className).not.toContain('lit')
})

test('mover: na Prata, Mover abre a janela de escolher a pasta', async () => {
  reads()
  openTreatment(server, {
    path: SILVER,
    rows: ROWS,
    treatedRuns: RUNS,
    view: { list: listOf({ tables: [notas({ lastRun: built() })] }) },
  })
  const page = await main()
  await page.findByRole('grid')
  fireEvent.click(page.getByRole('button', { name: 'Mover' }))
  expect(await screen.findByRole('dialog')).toBeTruthy()
})

test('acessos: no alto, leva a Configurações › Acessos com a tabela escolhida', async () => {
  reads()
  openTreatment(server, {
    path: GOLD,
    rows: ROWS,
    treatedRuns: RUNS,
    view: { list: listOf({ tables: [venda({ lastRun: built() })] }) },
  })
  const page = await main()
  await page.findByRole('grid')
  const acessos = page.getByRole('link', { name: 'Acessos' })
  expect(acessos.getAttribute('href')).toContain('/settings/access')
  expect(acessos.getAttribute('href')).toContain('table=venda')
  expect(page.getByRole('button', { name: 'Mover' })).toBeTruthy()
})

test('painel: fechado por padrão; a dona lê Leituras desta tabela', async () => {
  reads()
  openData(server, { tables: [lakeTable()], rows: ROWS }, BRONZE)
  const page = await main()
  await page.findByRole('grid')
  expect(page.queryByRole('link', { name: /Leituras desta tabela/ })).toBeNull()
  fireEvent.click(page.getByRole('button', { name: 'Detalhes da tabela' }))
  const link = await page.findByRole('link', { name: /Leituras desta tabela/ })
  expect(link.getAttribute('href')).toContain('table=bronze.sankhya__notas')
})

test.each([
  ['membro', 'member'],
  ['desenvolvedor', 'developer'],
])('sem acesso: para o %s, a Prata diz não encontrada, sem coluna nem falha', async (_, role) => {
  reads()
  openTreatment(server, {
    path: SILVER,
    rows: ROWS,
    treatedRuns: RUNS,
    role,
    view: { list: listOf({ tables: [notas()] }) },
  })
  const page = await main()
  expect(await page.findByText('Esta tabela não existe mais')).toBeTruthy()
  expect(page.queryByRole('columnheader')).toBeNull()
  expect(page.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
})

test('quem tem acesso abre: o membro vê as linhas, o frescor e a hora escrita; as abas de tratamento dizem quem vê', async () => {
  reads()
  openData(
    server,
    {
      // No copy time on the rows: "escrita às" can only come from the table's freshness.
      rows: { ...ROWS, copiedAt: null },
      granted: listOf({ tables: [notas({ lastRun: built(), rows: 3 })] }),
    },
    SILVER,
    'member',
  )
  const page = await main()
  await page.findByRole('grid', { name: /silver\.sankhya__notas/ })
  expect(page.getByRole('tab', { name: 'Linhas' }).getAttribute('aria-selected')).toBe('true')
  expect(page.getAllByText(/Em dia/).length).toBeGreaterThan(0)
  expect(page.getByText(/ · escrita às \d{2}:\d{2}$/)).toBeTruthy()
  expect(page.queryByRole('link', { name: 'Abrir o tratamento' })).toBeNull()
  const sentences = [
    ['Execuções', 'As execuções desta tabela ficam com quem administra os tratamentos.'],
    ['Qualidade', 'Os testes desta tabela ficam com quem administra os tratamentos.'],
    ['Linhagem', 'De onde vem e quem lê esta tabela ficam com quem administra os tratamentos.'],
    ['Permissões', 'Quem lê esta tabela fica com quem administra os acessos.'],
  ] as const
  for (const [tab, sentence] of sentences) {
    fireEvent.click(page.getByRole('tab', { name: tab }))
    expect(await page.findByText(sentence)).toBeTruthy()
  }
}, 30_000)

test('Abrir o tratamento leva à página do tratamento, não à aba Qualidade', async () => {
  reads()
  openTreatment(server, {
    path: GOLD,
    rows: ROWS,
    view: { list: listOf({ tables: [venda({ lastRun: built(), rows: 3 })] }) },
  })
  const page = await main()
  const link = await page.findByRole('link', { name: 'Abrir o tratamento' })
  expect(link.getAttribute('href')).toBe(`${LIST}/treatments/venda`)
})
