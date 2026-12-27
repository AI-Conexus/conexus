import type { Connection } from '@conexus/hub-api'
import { ConnectorEntry } from '@conexus/hub-api'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test, vi } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { connectionsHub, mount, pageOf, viewOf } from '../test-hub.tsx'
import { connectionOf } from '../utils/test-fixtures.ts'
import { copiedLake, readyLake } from '../utils/test-lake-fixtures.ts'
import { copiedLake } from '../utils/test-lake-fixtures.ts'

const server = hubServer()
const BASE = `*/api/companies/${COMPANY.id}/connections`

function field(name: string, label: string, visible: boolean) {
  const text = { 'pt-BR': `Ajuda de ${label}.`, en: `${label} help.` }
  const help = { text, url: 'https://example.test/guia' }
  return { name, label: { 'pt-BR': label, en: label }, maxLength: 200, help, visible }
}

const POSTGRES = ConnectorEntry.parse({
  id: 'postgresql',
  name: 'PostgreSQL',
  version: '1.0.0',
  category: { id: 'database', label: { 'pt-BR': 'Banco de dados', en: 'Database' } },
  summary: { 'pt-BR': 'O banco da empresa.', en: "The company's database." },
  logo: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><rect width="28" height="28"/></svg>',
  database: { defaultPort: 5432 },
  auth: 'client_credentials',
  tables: [],
  available: true,
  lakeUnavailable: null,
  subjects: [],
  fields: [
    field('host', 'Endereço', true),
    field('port', 'Porta', true),
    field('database', 'Banco', true),
    field('user', 'Usuário', true),
    field('password', 'Senha', false),
  ],
})

function databaseOf(
  reach: 'CLOUDFLARE' | 'DIRECT',
  discovery: NonNullable<Connection['database']>['discovery'] = { kind: 'IDLE' },
) {
  return connectionOf({
    connector: 'postgresql',
    name: 'Vendas',
    database: { reach, discovery },
  })
}

function open(connections: Connection[], mayManage = true) {
  const view = viewOf({ connections, connectors: [POSTGRES], mayManage })
  const hub = connectionsHub(view)
  server.use(...hub.handlers)
  const [first] = connections
  if (first) mount(pageOf(first))
  return hub
}

test('a página da ligação pela ponte diz o passo da máquina primeiro e só lê o comando quando pedem', async () => {
  let reads = 0
  server.use(
    http.get(`${BASE}/:id/bridge-command`, () => {
      reads += 1
      return HttpResponse.json({ command: 'cloudflared service install segredo-da-ponte' })
    }),
  )
  open([databaseOf('CLOUDFLARE')])
  const panel = await screen.findByRole('region', { name: 'A ponte' })
  const [first] = within(panel).getAllByRole('listitem')
  expect(first?.textContent).toContain('Use uma máquina só para a ponte')
  expect(reads).toBe(0)
  expect(screen.queryByText(/segredo-da-ponte/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Mostrar o comando' }))
  expect(await screen.findByText(/segredo-da-ponte/)).toBeTruthy()
  expect(screen.getByText(/O comando leva a senha da ponte/)).toBeTruthy()
})

test('pela internet não há painel da ponte, e Testar começa a descoberta', async () => {
  let asked = 0
  server.use(
    http.post(`${BASE}/:id/discover`, () => {
      asked += 1
      return new HttpResponse(null, { status: 202 })
    }),
  )
  open([databaseOf('DIRECT')])
  fireEvent.click(await screen.findByRole('button', { name: 'Testar' }))
  await waitFor(() => expect(asked).toBe(1))
  expect(screen.queryByRole('button', { name: 'Mostrar o comando' })).toBeNull()
})

test.each([
  [{ kind: 'RUNNING' } as const, /Lendo as tabelas do banco/],
  [
    { kind: 'FAILED', code: 'COPY_SOURCE_BRIDGE_OFFLINE' } as const,
    /A ponte da empresa está desligada/,
  ],
])('a descoberta %s diz a sua frase', async (discovery, sentence) => {
  open([databaseOf('CLOUDFLARE', discovery)])
  expect(await screen.findByText(sentence)).toBeTruthy()
})

test('num banco com o login recusado, Conectar de novo pede o banco de novo e não chama o Testar do kit', async () => {
  const called: string[] = []
  open([{ ...databaseOf('CLOUDFLARE'), state: 'NEEDS_REAUTH' }])
  server.use(
    http.get(`${BASE}/:id/lake-tables`, () => HttpResponse.json(copiedLake(['TGFCAB']))),
    http.put(`${BASE}/:id/credential`, async ({ request }) => {
      called.push(`credential ${String(Object(await request.json()).reach)}`)
      return HttpResponse.json({ connection: databaseOf('CLOUDFLARE') })
    }),
    http.post(`${BASE}/:id/test`, () => {
      called.push('kit test')
      return new HttpResponse(null, { status: 500 })
    }),
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Conectar de novo' }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.getByLabelText<HTMLInputElement>('Porta').value).toBe('5432')
  expect(await dialog.findByText(/a cópia recomeça do zero/)).toBeTruthy()
  for (const [label, value] of [
    ['Endereço', '10.0.0.5'],
    ['Banco', 'vendas'],
    ['Usuário', 'leitor'],
    ['Senha', 'outra'],
  ] as const)
    fireEvent.change(dialog.getByLabelText(label), { target: { value } })
  fireEvent.click(dialog.getByRole('button', { name: 'Conectar de novo' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(called).toEqual(['credential CLOUDFLARE'])
})

test('um membro lê os passos e não vê botão', async () => {
  open([databaseOf('CLOUDFLARE')], false)
  expect(await screen.findByText(/Use uma máquina só para a ponte/)).toBeTruthy()
  const command = screen.getByRole('button', { name: 'Mostrar o comando' })
  expect(command.hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('button', { name: 'Testar' }).hasAttribute('disabled')).toBe(true)
})

test('quando a descoberta termina, o assistente lista as tabelas sem recarregar', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    const connection = databaseOf('CLOUDFLARE', { kind: 'RUNNING' })
    const view = viewOf({
      connections: [connection],
      connectors: [POSTGRES],
      lake: readyLake({ tables: [] }),
    })
    server.use(...connectionsHub(view).handlers)
    mount(pageOf(connection))
    await screen.findByText(/Lendo as tabelas do banco/)
    fireEvent.click(await screen.findByRole('tab', { name: /^Tabelas/ }))
    function choose() {
      return screen.getByRole('button', { name: 'Escolher o que copiar' })
    }
    await waitFor(() => expect(choose()).toBeTruthy())
    view.lake = readyLake()
    view.connections = [
      { ...connection, database: { reach: 'CLOUDFLARE', discovery: { kind: 'IDLE' } } },
    ]
    await vi.advanceTimersByTimeAsync(5_100)
    await waitFor(() => expect(screen.queryByText(/Lendo as tabelas do banco/)).toBeNull())
    fireEvent.click(choose())
    const dialog = within(await screen.findByRole('dialog'))
    expect(await dialog.findByText('Parceiros')).toBeTruthy()
  } finally {
    vi.useRealTimers()
  }
})

test('num banco a seção diz que cada rodada lê todas, e uma que falhou no teste não diz "ainda não testada"', async () => {
  const connection = databaseOf('CLOUDFLARE', {
    kind: 'FAILED',
    code: 'COPY_SOURCE_BRIDGE_OFFLINE',
  })
  const failed = { ...connection, testedAt: '2026-12-23T12:00:00.000Z' }
  const view = viewOf({
    connections: [failed],
    connectors: [POSTGRES],
    lake: copiedLake(['TGFCAB']),
  })
  server.use(...connectionsHub(view).handlers)
  mount(pageOf(failed))
  expect(await screen.findByText(/Cada rodada lê inteiras todas as tabelas marcadas/)).toBeTruthy()
  expect(screen.queryByText(/ainda não testada/)).toBeNull()
})
