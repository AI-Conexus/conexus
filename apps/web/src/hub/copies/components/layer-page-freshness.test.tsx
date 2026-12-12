import { screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { notas, venda } from '../../treatment/test-hub.tsx'
import { LIST, lakeRun, lakeTable, openData, SANKHYA_FOLDER, treatedOf } from '../test-hub.tsx'

// The freshness text of each table in the layer and folder lists.
const server = hubServer()

/** The main of Dados, once the frame with its tree is up and the opening screen is gone. */
async function page() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

const RUN_STATES: readonly [string, Record<string, unknown>, RegExp][] = [
  ['COMPLETE', {}, /^Em dia · há /],
  [
    'ERROR',
    {
      outcome: 'ERROR',
      code: 'COPY_SOURCE_UNREACHABLE',
      failedTable: null,
      system: null,
      retryAt: null,
    },
    /^Caiu às \d/,
  ],
  [
    'ERROR com nova tentativa',
    {
      outcome: 'ERROR',
      code: 'COPY_SOURCE_UNREACHABLE',
      failedTable: null,
      system: null,
      retryAt: '2026-11-02T14:00:00.000Z',
    },
    /^Caiu às .* · nova tentativa às /,
  ],
  ['RUNNING', { outcome: 'RUNNING', stopping: false }, /^Copiando agora$/],
  ['RUNNING parando', { outcome: 'RUNNING', stopping: true }, /^Parando$/],
  ['INTERRUPTED', { outcome: 'INTERRUPTED', stoppedBy: null }, /^Parada às \d/],
  ['INTERRUPTED por alguém', { outcome: 'INTERRUPTED', stoppedBy: { name: 'Ana' } }, /por Ana$/],
]

test.each(RUN_STATES)(
  'frescor: a cópia %s tem o seu texto na lista da pasta',
  async (_, run, text) => {
    openData(server, { tables: [lakeTable({ lastRun: lakeRun(run) })] }, SANKHYA_FOLDER)
    const row = (await (await page()).findByRole('link', { name: 'Notas e pedidos' })).closest('tr')
    const cells = [...(row?.querySelectorAll('td') ?? [])].map((cell) => cell.textContent ?? '')
    expect(cells.some((cell) => text.test(cell))).toBe(true)
  },
)

test('frescor: sem rodada a tabela diz Ainda sem cópia', async () => {
  openData(server, { tables: [lakeTable({ lastRun: null })] }, SANKHYA_FOLDER)
  const row = (await (await page()).findByRole('link', { name: 'Notas e pedidos' })).closest('tr')
  expect(row?.textContent).toContain('Ainda sem cópia')
})

test('uma pasta com tabela caída avisa no alto com Religar', async () => {
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: null,
    system: null,
  })
  openData(server, { tables: [lakeTable({ lastRun })] }, SANKHYA_FOLDER)
  const main = await page()
  expect(await main.findByText('1 tabela caiu.')).toBeTruthy()
  expect(main.getByRole('link', { name: 'Religar' }).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/integrations/matriz`,
  )
})

test('o pé da pasta conta as tabelas dela', async () => {
  openData(server, { tables: [lakeTable()] }, SANKHYA_FOLDER)
  expect(await (await page()).findByText('1 tabela em Sankhya.')).toBeTruthy()
})

test('a pasta traz as colunas Nome, Descrição, Frescor e Linhas', async () => {
  openData(server, { tables: [lakeTable()] }, SANKHYA_FOLDER)
  const main = await page()
  await main.findByRole('link', { name: 'Notas e pedidos' })
  const heads = main.getAllByRole('columnheader').map((head) => head.textContent)
  expect(heads).toEqual(['Nome', 'Descrição', 'Frescor', 'Linhas'])
})

test('uma pasta que não existe mostra não encontrada e o painel continua', async () => {
  openData(server, {}, `${LIST}/catalog?layer=silver&folder=nada`)
  const main = await page()
  expect(await main.findByText('Esta pasta não existe ou você não a vê.')).toBeTruthy()
  expect(screen.getByRole('navigation', { name: 'Dados' })).toBeTruthy()
})

const AT = '2026-11-02T13:02:14.000Z'
const TREATED_RUNS: readonly [string, Record<string, unknown>, string | RegExp, string | null][] = [
  ['BUILT', { status: 'BUILT', rows: 10, at: AT }, /^Em dia · há /, '10'],
  ['FAILED', { status: 'FAILED', failure: 'x', line: null, at: AT }, /^Caiu às \d/, null],
  [
    'HELD',
    { status: 'HELD', tests: [], at: AT },
    /^Retida na última rodada · segue a versão das \d/,
    null,
  ],
  ['SKIPPED', { status: 'SKIPPED', at: AT }, 'Não rodou na última rodada', null],
]

test.each(TREATED_RUNS)(
  'frescor: a tabela da Prata %s tem o seu texto e as suas linhas',
  async (_, run, text, rows) => {
    const table = notas({
      name: 'clientes',
      label: { 'pt-BR': 'Clientes', en: 'Customers' },
      lastRun: run,
      lastBuiltAt: run.status === 'HELD' ? AT : null,
    })
    openData(server, { treated: treatedOf([table]) }, `${LIST}/catalog?layer=silver`)
    const row = (await (await page()).findByRole('link', { name: 'Clientes' })).closest('tr')
    const cells = [...(row?.querySelectorAll('td') ?? [])].map((cell) => cell.textContent ?? '')
    expect(cells.some((cell) => (typeof text === 'string' ? cell === text : text.test(cell)))).toBe(
      true,
    )
    if (rows !== null) expect(cells).toContain(rows)
  },
)

test('frescor: sem rodada a tabela do Ouro diz Ainda não tratada', async () => {
  openData(server, { treated: treatedOf([venda({ lastRun: null })]) }, `${LIST}/catalog?layer=gold`)
  const row = (await (await page()).findByText('gold.venda')).closest('tr')
  expect(row?.textContent).toContain('Ainda não tratada')
})

test('pasta da Prata para o membro: Nova pasta e Acessos desligados', async () => {
  openData(
    server,
    { treated: treatedOf([notas({ name: 'vendas__pedidos' })]) },
    `${LIST}/catalog?layer=silver&folder=vendas`,
    'developer',
  )
  const main = await page()
  await main.findByRole('heading', { level: 1, name: 'vendas' })
  const buttons = main
    .queryAllByRole('button')
    .filter((one) => ['Acessos', 'Nova pasta'].includes(one.textContent ?? ''))
  for (const button of buttons) expect(button.hasAttribute('disabled')).toBe(true)
  expect(main.queryByRole('button', { name: 'Nova pasta' })).toBeNull()
})
