import { ConnectionId, ConnectionSlug, TreatedTables } from '@conexus/hub-api'
import { screen, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { connection, lakeRun, lakeTable, openData, treatedTable } from '../test-hub.tsx'

const server = hubServer()
afterEach(() => vi.useRealTimers())
const HOME = `/${COMPANY.nickname}/data`
const BUILT = { status: 'BUILT', rows: 118402, at: '2026-11-02T13:02:14.000Z' }
const OTHER_ID = '33333333-3333-4333-8333-333333333333'
const ID_ONE = '44444444-4444-4444-8444-444444444444'

function open(held: Parameters<typeof openData>[1]) {
  return openData(server, held, HOME, 'owner')
}

function treatedOf(...tables: object[]) {
  return TreatedTables.parse({ lake: 'CURRENT', lastRun: null, tables })
}

async function page() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

function card(name: string) {
  return within(screen.getByRole('link', { name: new RegExp(`^${name}\\b`) }))
}

test('um sistema com várias tabelas caídas tem uma linha e um Religar só', async () => {
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: 'sankhya__notas',
    system: null,
  })
  open({
    tables: [lakeTable({ lastRun }), lakeTable({ id: OTHER_ID, name: 'sankhya__itens', lastRun })],
  })
  const main = await page()
  const attention = within(await main.findByRole('region', { name: 'Precisa de você' }))
  expect(await attention.findByRole('link', { name: 'Copiar de novo' })).toBeTruthy()
  expect(attention.getAllByRole('link', { name: 'Copiar de novo' })).toHaveLength(1)
  expect(attention.getByText('2 tabelas caíram com ele. Nada se perdeu.')).toBeTruthy()
  expect(attention.getByRole('link', { name: /^Matriz/ }).getAttribute('href')).toBe(
    `${HOME}/sources/matriz`,
  )
})

test('uma camada em parte diz quantas de quantas, e uma sem tabela diz Nenhuma tabela', async () => {
  open({
    tables: [lakeTable(), lakeTable({ id: OTHER_ID, name: 'sankhya__itens', lastRun: null })],
    treated: treatedOf(
      treatedTable('silver', ID_ONE, BUILT),
      treatedTable('silver', OTHER_ID, null),
    ),
  })
  await screen.findByRole('heading', { name: 'Bronze' })
  expect(card('Bronze').getByText('1 de 2 copiadas')).toBeTruthy()
  expect(card('Prata').getByText('1 de 2 tratadas')).toBeTruthy()
  expect(card('Ouro').getByText('Nenhuma tabela')).toBeTruthy()
})

test('o Religar que não dá para mostrar é dito, com tentar de novo', async () => {
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: 'sankhya__notas',
    system: null,
  })
  open({
    tables: [lakeTable({ lastRun })],
    answer: () => HttpResponse.json({}, { status: 500 }),
  })
  expect(
    await screen.findByText(
      /Não deu para ler as ligações, por isso o botão para resolver a queda não aparece/,
    ),
  ).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Copiar de novo' })).toBeNull()
})

const SECOND = ConnectionId.parse('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
const UNCOPIABLE = ConnectionId.parse('cccccccc-cccc-4ccc-8ccc-cccccccccccc')

test('a contagem de sistemas é a de Fontes: uma ligação que o lake não copia não conta', async () => {
  // Within a day of the fixture's last copy, so the system is "em dia".
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-11-02T16:00:00.000Z') })
  open({
    connections: [
      connection(),
      connection({ id: UNCOPIABLE, connector: 'hubspot', slug: ConnectionSlug.parse('crm') }),
    ],
    tables: [lakeTable()],
  })
  expect(await (await page()).findByText('1 sistema · 1 em dia')).toBeTruthy()
})

test('um membro conta só os sistemas de que lê alguma tabela', async () => {
  // Within a day of the fixture's last copy, so the system is "em dia".
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-11-02T16:00:00.000Z') })
  openData(
    server,
    {
      connections: [
        connection(),
        connection({ id: SECOND, name: 'Filial', slug: ConnectionSlug.parse('filial') }),
      ],
      tables: [lakeTable()],
    },
    HOME,
    'member',
  )
  expect(await (await page()).findByText('1 sistema · 1 em dia')).toBeTruthy()
})

test('as ligações que não dão para ler são ditas uma vez, com um Tentar de novo só', async () => {
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: 'sankhya__notas',
    system: null,
  })
  open({
    tables: [lakeTable({ lastRun })],
    answer: () => HttpResponse.json({}, { status: 500 }),
  })
  await screen.findByText(/por isso o botão para resolver a queda não aparece/)
  expect(screen.getAllByRole('button', { name: 'Tentar de novo' })).toHaveLength(1)
  expect(screen.queryByText('Não deu para ler as ligações agora.')).toBeNull()
})

test('cada camada leva o círculo da árvore, e as duas linhas do pé dividem um quadro, cada uma com o seu "›"', async () => {
  open({ tables: [lakeTable()] })
  // Empty, half and whole (card #2472), as the tree draws them.
  function mark(layer: string) {
    const heading = screen.getByRole('heading', { name: layer })
    const ring = heading.querySelector('[data-slot=layer-ring]')
    return [
      ring?.getAttribute('data-layer'),
      ring?.querySelector('path')?.getAttribute('d') ?? null,
    ]
  }
  await screen.findByRole('heading', { name: 'Bronze' })
  expect(mark('Bronze')).toEqual(['bronze', null])
  expect(mark('Prata')).toEqual(['silver', 'M8 2a6 6 0 0 1 0 12Z'])
  expect(mark('Ouro')).toEqual(['gold', 'M8 2a6 6 0 1 1 0 12a6 6 0 0 1 0-12Z'])
  const sources = await screen.findByRole('link', { name: /sistemas? ·/ })
  const runs = await screen.findByRole('link', { name: /execuç(ão|ões) hoje/ })
  expect(runs.parentElement).toBe(sources.parentElement)
  expect(sources.querySelector('svg.lucide-chevron-right')).toBeTruthy()
})

test('com um sistema caído, mesmo com outra tabela dele em dia, ele não conta como em dia', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-11-02T16:00:00.000Z') })
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: 'sankhya__itens',
    system: null,
  })
  open({ tables: [lakeTable(), lakeTable({ id: OTHER_ID, name: 'sankhya__itens', lastRun })] })
  expect(await (await page()).findByText('1 sistema · 0 em dia')).toBeTruthy()
})

// Card #2425: a refused "Testar" leaves no failed copy, and the state is the connection's.
test('uma ligação recusada sem cópia caída diz o estado de Fontes e oferece Conectar de novo', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-11-02T16:00:00.000Z') })
  open({
    connections: [connection({ state: 'NEEDS_REAUTH', refusedAt: '2026-11-02T13:00:00.000Z' })],
    tables: [lakeTable()],
  })
  const main = await page()
  const attention = within(await main.findByRole('region', { name: 'Precisa de você' }))
  expect(await attention.findByText(/^Chaves recusadas desde/)).toBeTruthy()
  expect(attention.getByRole('link', { name: 'Conectar de novo' })).toBeTruthy()
  expect(await main.findByText('1 sistema · 0 em dia')).toBeTruthy()
})

// Card #2425: the same rule as Fontes, which shows a member no button.
test('um membro vê a queda e a recusa na Visão geral, sem Conectar de novo nem Copiar de novo', async () => {
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: 'sankhya__notas',
    system: null,
  })
  const refused = connection({
    ...{ id: SECOND, name: 'Filial', slug: ConnectionSlug.parse('filial') },
    ...{ state: 'NEEDS_REAUTH', refusedAt: '2026-11-02T13:00:00.000Z' },
  })
  const filial = { id: SECOND, name: 'Filial', connector: 'sankhya' }
  openData(
    server,
    {
      connections: [connection(), refused],
      tables: [
        lakeTable({ lastRun }),
        lakeTable({ id: OTHER_ID, name: 'sankhya__filial_notas', connection: filial }),
      ],
    },
    HOME,
    'member',
  )
  const main = await page()
  const attention = within(await main.findByRole('region', { name: 'Precisa de você' }))
  expect(await attention.findByText(/^Chaves recusadas desde/)).toBeTruthy()
  expect(attention.getByText(/^Caiu em/)).toBeTruthy()
  expect(attention.queryByRole('link', { name: /de novo$/ })).toBeNull()
})

// Card #2424: a scheduled round after the refusal only records it.
test('a Visão geral diz a hora da recusa, não a da rodada que só a registrou', async () => {
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_NEEDS_REAUTH',
    failedTable: null,
    system: null,
  })
  openData(
    server,
    {
      connections: [connection({ state: 'NEEDS_REAUTH', refusedAt: '2026-10-30T13:00:00.000Z' })],
      tables: [lakeTable({ lastRun })],
    },
    HOME,
    'member',
  )
  const main = await page()
  const attention = within(await main.findByRole('region', { name: 'Precisa de você' }))
  expect(await attention.findByText(/^Chaves recusadas desde 30\/10/)).toBeTruthy()
  expect(await card('Bronze').findByText(/caiu em 30\/10/)).toBeTruthy()
  expect(main.queryByText(/02\/11/)).toBeNull()
})
