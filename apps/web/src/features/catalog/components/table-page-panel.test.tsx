import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { listOf, notas, openTreatment, venda } from '../../transformation/test-hub.tsx'
import { LIST, lakeRun, lakeTable, openData } from '../test-hub.tsx'

// The side panel and the grid's cells on a Bronze table: what the panel shows to whom, how it
// closes, the sheet of a narrow screen, and the record of the chosen row.
const server = hubServer()
const BRONZE = `${LIST}/bronze/sankhya__notas`
const ROWS = {
  kind: 'ROWS' as const,
  columns: [
    { name: 'pagamento', type: 'varchar' },
    { name: 'valor', type: 'double' },
  ],
  rows: [
    ['pix', '10.5'],
    ['boleto', null],
  ],
  more: false,
  copiedAt: null,
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function open(role = 'owner') {
  openData(server, { tables: [lakeTable()], rows: ROWS }, BRONZE, role)
  await screen.findByRole('navigation', { name: 'Dados' }, { timeout: 25_000 })
  const page = within(screen.getByRole('main'))
  return { page, grid: within(await page.findByRole('grid', { name: /bronze\.sankhya__notas/ })) }
}

test.each([
  ['membro', 'member'],
  ['desenvolvedor', 'developer'],
])('painel: o %s, que não vê o Registro, não lê Leituras desta tabela', async (_, role) => {
  const { page } = await open(role)
  fireEvent.click(page.getByRole('button', { name: 'Detalhes da tabela' }))
  expect(await page.findByRole('region', { name: 'Detalhes' })).toBeTruthy()
  expect(page.queryByRole('link', { name: /Leituras desta tabela/ })).toBeNull()
})

test('painel: encaixado ao lado, com o título e Fechar; o botão que o abre o fecha', async () => {
  const { page } = await open()
  const button = page.getByRole('button', { name: 'Detalhes da tabela' })
  expect(button.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(button)
  const panel = await page.findByRole('complementary', { name: 'Detalhes da tabela' })
  expect(button.getAttribute('aria-expanded')).toBe('true')
  expect(within(panel).getByRole('heading', { name: 'Detalhes' })).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button', { name: 'Fechar' }))
  await waitFor(() => expect(page.queryByRole('complementary')).toBeNull())
  fireEvent.click(button)
  await page.findByRole('complementary')
  fireEvent.click(button)
  await waitFor(() => expect(page.queryByRole('complementary')).toBeNull())
})

test('painel: abaixo de 1024 px é uma folha sobre a página, com Fechar', async () => {
  vi.spyOn(globalThis, 'matchMedia').mockImplementation((media: string) =>
    Object.assign(new EventTarget(), {
      matches: media === '(max-width: 1023px)',
      media,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => true,
    }),
  )
  const { page } = await open()
  fireEvent.click(page.getByRole('button', { name: 'Detalhes da tabela' }))
  const sheet = await screen.findByRole('dialog', { name: 'Detalhes da tabela' })
  expect(page.queryByRole('complementary')).toBeNull()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Fechar' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('grade: a célula escolhida abre o registro da linha, campo a campo, nulo em itálico', async () => {
  const { page, grid } = await open()
  fireEvent.click(grid.getByText('boleto'))
  const panel = within(await page.findByRole('complementary', { name: 'Detalhes da tabela' }))
  expect(panel.getByText('Linha 2 · pagamento = boleto')).toBeTruthy()
  expect(panel.getByText('Registro da linha 2')).toBeTruthy()
  expect(panel.getByText('pagamento').nextSibling?.textContent).toBe('boleto')
  const missing = panel.getByText('nulo')
  expect(panel.getByText('valor').nextSibling?.firstChild).toBe(missing)
  expect(missing.className).toContain('italic')
})

function pressEscape() {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
}

async function choose(grid: ReturnType<typeof within>, value: string) {
  const cell = grid.getByText(value).closest('td') ?? document.body
  cell.focus()
  fireEvent.click(cell)
  await screen.findByRole('complementary', { name: 'Detalhes da tabela' })
  return cell
}

test('painel: o Escape o fecha e o foco fica na célula escolhida', async () => {
  const { page, grid } = await open()
  const cell = await choose(grid, 'boleto')
  pressEscape()
  await waitFor(() => expect(page.queryByRole('complementary')).toBeNull())
  expect(document.activeElement).toBe(cell)
})

test('painel: o Escape com o foco dentro dele devolve o foco à célula', async () => {
  const { page, grid } = await open()
  const cell = await choose(grid, 'boleto')
  screen.getByRole('button', { name: /Deu certo|Copiado|Em dia/ }).focus()
  pressEscape()
  await waitFor(() => expect(page.queryByRole('complementary')).toBeNull())
  expect(document.activeElement).toBe(cell)
})

test('painel: aberto pelo botão, o Escape devolve o foco ao botão', async () => {
  const { page } = await open()
  const button = page.getByRole('button', { name: 'Detalhes da tabela' })
  button.focus()
  fireEvent.click(button)
  const panel = await page.findByRole('complementary', { name: 'Detalhes da tabela' })
  panel.querySelector('button')?.focus()
  pressEscape()
  await waitFor(() => expect(page.queryByRole('complementary')).toBeNull())
  expect(document.activeElement).toBe(button)
})

test('painel: o Escape que outra camada já atendeu não fecha o painel', async () => {
  const { page, grid } = await open()
  const cell = await choose(grid, 'boleto')
  const taken = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  taken.preventDefault()
  fireEvent(cell, taken)
  fireEvent.keyDown(cell, { key: 'a' })
  expect(page.queryByRole('complementary')).not.toBeNull()
})

test('grade: o número fica à direita e o texto à esquerda', async () => {
  const { grid } = await open()
  expect(grid.getByText('10.5').closest('[class*="text-right"]')).not.toBeNull()
  expect(grid.getByText('pix').closest('[class*="text-right"]')).toBeNull()
})

test('pé da grade: escrita às <hora> da última rodada', async () => {
  const { page } = await open()
  expect(await page.findByText(/ · escrita às \d{2}:\d{2}$/)).toBeTruthy()
})

test('uma tabela do Bronze que caiu não diz escrita às nem Atualizada: a rodada não escreveu', async () => {
  const fell = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: null,
    system: null,
  })
  openData(server, { tables: [lakeTable({ lastRun: fell })], rows: ROWS }, BRONZE)
  await screen.findByRole('navigation', { name: 'Dados' }, { timeout: 25_000 })
  const page = within(screen.getByRole('main'))
  expect(await page.findByText(/^118\.402 linhas · mostrando 2/)).toBeTruthy()
  expect(page.queryByText(/escrita às/)).toBeNull()
  fireEvent.click(page.getByRole('button', { name: 'Detalhes da tabela' }))
  const details = within(await page.findByRole('region', { name: 'Detalhes' }))
  expect(details.getByText('Atualizada').nextSibling?.textContent).toBe('—')
})

test('Qualidade do Bronze diz que regras por coluna ainda não existem', async () => {
  const { page } = await open()
  fireEvent.click(page.getByRole('tab', { name: 'Qualidade' }))
  expect(await page.findByText('Regras por coluna ainda não existem no Bronze.')).toBeTruthy()
})

const THIS_YEAR = { at: '2026-11-12T13:00:00.000Z', by: { name: 'Marina' } }
const MB = 6_100_000

async function fact(label: string) {
  const details = within(await screen.findByRole('region', { name: 'Detalhes' }))
  return details.getByText(label).nextSibling?.textContent
}

async function openDetails() {
  await screen.findByRole('navigation', { name: 'Dados' }, { timeout: 25_000 })
  const page = within(screen.getByRole('main'))
  fireEvent.click(await page.findByRole('button', { name: 'Detalhes da tabela' }))
  await screen.findByRole('region', { name: 'Detalhes' })
}

function onBronze(fields: Record<string, unknown>) {
  openData(server, { tables: [lakeTable({ created: THIS_YEAR, ...fields })], rows: ROWS }, BRONZE)
}

function onSilver(fields: Record<string, unknown>) {
  openTreatment(server, {
    path: `${LIST}/silver/sankhya__notas`,
    rows: ROWS,
    view: {
      list: listOf({ tables: [notas({ created: THIS_YEAR, ...fields })] }),
      copied: [lakeTable({ bytes: 999, created: { at: THIS_YEAR.at, by: null } })],
    },
  })
}

function onGold(fields: Record<string, unknown>) {
  openTreatment(server, {
    path: `${LIST}/gold/venda`,
    rows: ROWS,
    view: { list: listOf({ tables: [venda({ created: THIS_YEAR, ...fields })] }) },
  })
}

const LAYERS = [
  ['Bronze', onBronze],
  ['Prata', onSilver],
  ['Ouro', onGold],
] as const

const SIZES = [
  [MB, '6,1 MB'],
  [812, '812 bytes'],
  [0, '0 bytes'],
  [1_000, '1 kB'],
  [1_500, '1,5 kB'],
  [1_200_000_000, '1,2 GB'],
  [null, '—'],
] as const

test.each(LAYERS)('detalhes: a ordem das linhas na %s', async (_, open) => {
  open({ bytes: MB })
  await openDetails()
  const details = within(screen.getByRole('region', { name: 'Detalhes' }))
  expect(
    details
      .getAllByRole('term')
      .slice(0, 4)
      .map((one) => one.textContent),
  ).toEqual(['Linhas', 'Tamanho', 'Atualizada', 'Criada'])
})

test.each(
  LAYERS.flatMap(([layer, open]) =>
    SIZES.map(([bytes, said]) => [layer, said, bytes, open] as const),
  ),
)('detalhes: na %s, o tamanho se lê %s', async (_, said, bytes, open) => {
  open({ bytes })
  await openDetails()
  await waitFor(async () => expect(await fact('Tamanho')).toBe(said))
})

const CREATED = [
  ['dia e quem criou', THIS_YEAR, '12/11, por Marina'],
  ['sem pessoa registrada', { at: THIS_YEAR.at, by: null }, '12/11'],
  ['de outro ano', { at: '2025-11-12T13:00:00.000Z', by: null }, '12/11/2025'],
] as const

test.each(
  LAYERS.flatMap(([layer, open]) =>
    CREATED.map(([what, created, said]) => [layer, what, said, created, open] as const),
  ),
)('detalhes: na %s, Criada %s', async (_, __, said, created, open) => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-01T12:00:00.000Z') })
  open({ created })
  await openDetails()
  await waitFor(async () => expect(await fact('Criada')).toBe(said))
})

test('detalhes: sem criação registrada, Criada se lê —', async () => {
  onBronze({ created: null })
  await openDetails()
  await waitFor(async () => expect(await fact('Criada')).toBe('—'))
})

test('detalhes: abrir o painel não pede nada além do que a página já pediu', async () => {
  const asked: string[] = []
  function note({ request }: { request: Request }) {
    asked.push(new URL(request.url).pathname)
  }
  server.events.on('request:start', note)
  onBronze({})
  await screen.findByRole('navigation', { name: 'Dados' }, { timeout: 25_000 })
  const page = within(screen.getByRole('main'))
  await page.findByText(/ · escrita às/)
  const before = asked.length
  await openDetails()
  await waitFor(async () => expect(await fact('Tamanho')).toBe('6,1 MB'))
  expect(asked.slice(before)).toEqual([])
  server.events.removeListener('request:start', note)
})
