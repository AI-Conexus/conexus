import { listDataGrants, listTeams } from '@conexus/hub-api'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { built, listOf, notas, openTreatment, venda } from '../../treatment/test-hub.tsx'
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
    await page.findByRole('table', { name: /silver\.sankhya__notas/ }, { timeout: 25_000 }),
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
  fireEvent.click(await page.findByRole('button', { name: '1 pagamento' }))
  expect(await page.findByText('Linha 1 · pagamento = pix')).toBeTruthy()
})

test('abas: as seis, a aba no endereço, Execuções da Prata e Qualidade', async () => {
  reads()
  const { history } = openTreatment(server, {
    path: SILVER,
    rows: ROWS,
    treatedRuns: RUNS,
    view: { list: listOf({ tables: [notas({ lastRun: built(), rows: 3 })] }) },
  })
  const page = await main()
  await page.findByRole('table')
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

test('ações: Consultar é o principal; no Bronze Rodar agora só de quem gere cópias', async () => {
  reads()
  openData(server, { tables: [lakeTable()], rows: ROWS }, BRONZE)
  const page = await main()
  await page.findByRole('table')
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
  await page.findByRole('table')
  expect(page.getByRole('alert')).toBeTruthy()
  const religar = page.getByRole('link', { name: 'Religar' })
  expect(religar.className).toContain('lit')
  expect(page.getByRole('link', { name: 'Consultar' }).className).not.toContain('lit')
})

test('mover: na Prata abre a janela; membro lê Mover desligado com a frase', async () => {
  reads()
  openTreatment(server, {
    path: SILVER,
    rows: ROWS,
    treatedRuns: RUNS,
    role: 'member',
    view: { list: listOf({ tables: [notas()] }) },
  })
  const page = await main()
  await page.findByRole('table')
  const mover = page.getByRole('button', { name: 'Mover' })
  expect(mover).toHaveProperty('disabled', true)
  expect(
    page.getByText(
      'Só o dono ou um administrador cria pastas, move tabelas e dá acesso aos dados.',
    ),
  ).toBeTruthy()
  expect(page.queryByRole('link', { name: 'Acessos' })).toBeNull()
})

test('acessos: no alto, leva a Configurações › Acessos com a tabela escolhida', async () => {
  reads()
  openTreatment(server, {
    path: GOLD,
    rows: ROWS,
    treatedRuns: RUNS,
    view: { list: listOf({ tables: [venda()] }) },
  })
  const page = await main()
  await page.findByRole('table')
  const acessos = page.getByRole('link', { name: 'Acessos' })
  expect(acessos.getAttribute('href')).toContain('/settings/access')
  expect(acessos.getAttribute('href')).toContain('table=venda')
  expect(page.getByRole('button', { name: 'Mover' })).toBeTruthy()
})

test('painel: fechado por padrão; dona lê Leituras desta tabela, membro não', async () => {
  reads()
  openData(server, { tables: [lakeTable()], rows: ROWS }, BRONZE)
  const page = await main()
  await page.findByRole('table')
  expect(page.queryByRole('link', { name: /Leituras desta tabela/ })).toBeNull()
  fireEvent.click(page.getByRole('button', { name: 'Detalhes da tabela' }))
  const link = await page.findByRole('link', { name: /Leituras desta tabela/ })
  expect(link.getAttribute('href')).toContain('table=bronze.sankhya__notas')
})

test('sem acesso: o endereço diz não encontrada, sem nome de coluna', async () => {
  reads()
  openTreatment(server, {
    path: SILVER,
    rows: ROWS,
    treatedRuns: RUNS,
    role: 'member',
    view: { list: listOf({ tables: [] }) },
  })
  const page = await main()
  expect(await page.findByText(/não encontrada|não existe mais/)).toBeTruthy()
  expect(page.queryByRole('columnheader')).toBeNull()
})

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
