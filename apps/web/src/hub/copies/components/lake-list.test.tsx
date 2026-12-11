import { ConnectionId } from '@conexus/hub-api'
import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { connection, LIST, lakeRun, lakeTable, openData, SANKHYA_FOLDER } from '../test-hub.tsx'

// Dados, the lake's tables grouped by the connection that copies them (criterion 55).
const server = hubServer()

const FISCAL = '33333333-3333-4333-8333-333333333333'
const FILIAL = ConnectionId.parse('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
const NFE = lakeTable({
  id: FISCAL,
  name: 'sankhya__notas_nfe',
  label: { 'pt-BR': 'Dados da NF-e', en: 'NF-e data' },
  source: 'TGFNFE',
  mode: { kind: 'FULL' },
  rows: 9210,
})

async function list() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

test('Dados mostra a tabela pelo rótulo, com o nome no lago e "<sistema> · <origem>" embaixo, e Em dia (critério 55)', async () => {
  openData(server, { tables: [lakeTable(), NFE] }, SANKHYA_FOLDER)
  const main = await list()
  const label = await main.findByRole('link', { name: 'Notas e pedidos' })
  expect(label.getAttribute('href')).toBe(`${LIST}/lake/11111111-1111-4111-8111-111111111111`)
  expect(main.queryByRole('link', { name: 'sankhya__notas' })).toBeNull()
  const row = label.closest('tr')
  if (row === null) throw new Error('the row of the table')
  expect(row.textContent).toContain('bronze.sankhya__notas · Sankhya · TGFCAB')
  expect(within(row).getByText('Em dia')).toBeTruthy()
  expect(within(row).getByText('02/11 10:02')).toBeTruthy()
  expect(within(row).getByText('118.402')).toBeTruthy()
  expect(within(row).getByText('24 h')).toBeTruthy()
  expect(main.getByText('Matriz · Lake · 2 tabelas')).toBeTruthy()
  expect(main.getByRole('link', { name: 'Dados da NF-e' })).toBeTruthy()
})

test('com duas ligações do mesmo sistema, cada ligação é um grupo com o nome dela e as tabelas dela', async () => {
  const other = lakeTable({
    id: FISCAL,
    connection: { id: FILIAL, name: 'Filial', connector: 'sankhya' },
    name: 'sankhya__filial',
  })
  openData(
    server,
    {
      connections: [connection(), connection({ id: FILIAL, name: 'Filial' })],
      tables: [lakeTable(), other],
    },
    SANKHYA_FOLDER,
  )
  const main = await list()
  expect(await main.findByText('Matriz · Lake · 1 tabela')).toBeTruthy()
  expect(main.getByText('Filial · Lake · 1 tabela')).toBeTruthy()
  expect(main.queryByText(/Sankhya · .*Lake/)).toBeNull()
  const matriz = main.getByRole('table', { name: 'Matriz' })
  const filial = main.getByRole('table', { name: 'Filial' })
  expect(within(filial).getByText(/sankhya__filial/)).toBeTruthy()
  expect(within(filial).queryByText(/sankhya__notas/)).toBeNull()
  expect(within(matriz).getByText(/sankhya__notas/)).toBeTruthy()
  expect(within(matriz).queryByText(/sankhya__filial/)).toBeNull()
})

test('a ligação de nome igual ao do sistema não repete o sistema no título do grupo', async () => {
  openData(
    server,
    {
      connections: [connection({ name: 'Sankhya' })],
      tables: [
        lakeTable({ connection: { id: connection().id, name: 'Sankhya', connector: 'sankhya' } }),
      ],
    },
    SANKHYA_FOLDER,
  )
  const main = await list()
  expect(await main.findByText('Sankhya · Lake · 1 tabela')).toBeTruthy()
})

test('uma rodada aberta diz Rodando… e sem hora; a com erro diz Com erro e a frase do código; a interrompida diz Interrompida.', async () => {
  const running = lakeTable({ lastRun: lakeRun({ outcome: 'RUNNING', endedAt: undefined }) })
  const failed = lakeTable({
    id: FISCAL,
    label: { 'pt-BR': 'Dados da NF-e', en: 'NF-e data' },
    name: 'sankhya__notas_nfe',
    lastRun: lakeRun({
      outcome: 'ERROR',
      code: 'COPY_SOURCE_UNREACHABLE',
      failedTable: 'sankhya__notas_nfe',
      system: null,
    }),
  })
  openData(server, { tables: [running, failed] }, SANKHYA_FOLDER)
  const main = await list()
  const first = (await main.findByRole('link', { name: 'Notas e pedidos' })).closest('tr')
  const second = main.getByRole('link', { name: 'Dados da NF-e' }).closest('tr')
  if (first === null || second === null) throw new Error('the rows')
  expect(within(first).getByText('Rodando…')).toBeTruthy()
  expect(first.textContent).not.toContain('02/11')
  expect(within(second).getByText('Com erro')).toBeTruthy()
  expect(
    within(second).getByText('Sankhya não respondeu. A próxima rodada tenta de novo.'),
  ).toBeTruthy()
})

test('a rodada interrompida diz Interrompida. na lista', async () => {
  openData(
    server,
    { tables: [lakeTable({ lastRun: lakeRun({ outcome: 'INTERRUPTED' }) })] },
    SANKHYA_FOLDER,
  )
  const main = await list()
  expect(await main.findByText('Interrompida.')).toBeTruthy()
})

test('a pasta da fonte mostra só a ligação que tem tabela nela', async () => {
  openData(
    server,
    {
      connections: [connection(), connection({ id: FILIAL, name: 'Loja A' })],
      tables: [lakeTable()],
    },
    SANKHYA_FOLDER,
  )
  const main = await list()
  expect(await main.findByText('Matriz · Lake · 1 tabela')).toBeTruthy()
  expect(main.queryByText(/Loja A/)).toBeNull()
})

test('a árvore conta as tabelas do lago em Bronze e diz quantas são', async () => {
  openData(server, { tables: [lakeTable(), NFE] }, SANKHYA_FOLDER)
  const nav = within(await screen.findByRole('navigation', { name: 'Dados' }))
  expect(await nav.findByRole('link', { name: 'Bronze 2' })).toBeTruthy()
  expect(nav.getByText('2 tabelas no lake')).toBeTruthy()
})

test('a falha de ler as tabelas do lago diz a frase de hoje e Tentar de novo lê outra vez', async () => {
  let fail = true
  openData(
    server,
    {
      tables: [lakeTable()],
      lakeAnswer: () => (fail ? refusal('DATABASE_UNAVAILABLE') : undefined),
    },
    SANKHYA_FOLDER,
  )
  const main = await list()
  const alert = await main.findByRole('alert')
  expect(alert.textContent).toBe(
    'Não deu para ler o catálogo agora. Nada foi apagado. Tente de novo em instantes.',
  )
  fail = false
  fireEvent.click(main.getByRole('button', { name: 'Tentar de novo' }))
  expect(await main.findByRole('link', { name: 'Notas e pedidos' })).toBeTruthy()
})

const STATES = [
  [{ state: 'QUEUED', read: 0 }, 'Na fila'],
  [{ state: 'COPYING', read: 30000 }, 'Copiando · 30.000 linhas'],
  [{ state: 'COPYING', read: 1 }, 'Copiando · 1 linha'],
  [{ state: 'COPIED', read: 1204511 }, 'Copiada · 1.204.511 linhas'],
  [{ state: 'UPDATING', read: 57 }, 'Atualizando o lake'],
  [{ state: 'FAILED', read: 57 }, 'Com erro'],
  [null, 'Rodando…'],
] as const

test.each(STATES)(
  'Dados na rodada aberta: %o diz "%s", sem a hora do fim',
  async (progress, said) => {
    const lastRun = lakeRun({ outcome: 'RUNNING', progress })
    openData(server, { tables: [lakeTable({ lastRun })] }, SANKHYA_FOLDER)
    const main = await list()
    const row = (await main.findByRole('link', { name: 'Notas e pedidos' })).closest('tr')
    if (row === null) throw new Error('the row')
    expect(within(row).getByText(said)).toBeTruthy()
    expect(row.textContent).not.toContain('—')
  },
)

test('o título da ligação diz há quanto tempo a rodada aberta corre; fechada, não diz', async () => {
  const startedAt = new Date(Date.now() - 370_000).toISOString()
  openData(
    server,
    { tables: [lakeTable({ lastRun: lakeRun({ outcome: 'RUNNING', startedAt }) })] },
    SANKHYA_FOLDER,
  )
  const main = await list()
  expect(
    await main.findByText(/^Matriz · Lake · 1 tabela · Rodando · há 6 min 1\d s$/),
  ).toBeTruthy()
})

const PARENT = { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' }
const MISSING = [
  {
    missing: { kind: 'LIST', parent: PARENT, weekly: true },
    label: 'Notas excluídas',
    source: 'TGFCAB_EXC',
    sentence:
      'O Conexus não encontrou Notas excluídas (TGFCAB_EXC) neste Sankhya. O que for excluído de Notas e pedidos sai do lake na leitura inteira de domingo.',
  },
  {
    missing: { kind: 'LIST', parent: PARENT, weekly: false },
    label: 'Notas excluídas',
    source: 'TGFCAB_EXC',
    sentence:
      'O Conexus não encontrou Notas excluídas (TGFCAB_EXC) neste Sankhya. O que for excluído de Notas e pedidos só sai do lake quando você clicar Ler tudo de novo.',
  },
  {
    missing: { kind: 'TABLE' },
    label: 'Notas canceladas',
    source: 'TGFCAN',
    sentence:
      'O Conexus não encontrou Notas canceladas (TGFCAN) neste Sankhya. A cópia segue sem ela e volta a lê-la quando ela aparecer.',
  },
]

test.each(MISSING)(
  'a lista de Dados mostra a tabela que falta com o selo e a frase: $missing',
  async ({ missing, label, source, sentence }) => {
    const table = lakeTable({
      missing,
      label: { 'pt-BR': label, en: label },
      source,
      lastRun: null,
    })
    openData(server, { tables: [table] }, SANKHYA_FOLDER)
    const main = await list()
    const row = (await main.findByRole('link', { name: label })).closest('tr')
    if (row === null) throw new Error('the row of the table')
    expect(within(row).getByText('Não encontrada')).toBeTruthy()
    expect(within(row).getByText(sentence)).toBeTruthy()
    expect(within(row).queryByText('Em dia')).toBeNull()
  },
)
