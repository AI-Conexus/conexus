import { listConnections, listDataGrants, listTeams } from '@conexus/hub-api'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { ANA, COMPANY } from '../../../platform/fixtures.ts'
import { i18n } from '../../../platform/i18n.ts'
import {
  companyRead,
  hubServer,
  memberView,
  refusal,
  sessionRead,
} from '../../../platform/test-hub.tsx'
import { KIT_SANKHYA } from '../../../platform/test-kit.ts'
import { connection, lakeTable } from '../../copies/test-hub.tsx'
import { listOf, MODEL_ID, notas, venda } from '../../treatment/test-hub.tsx'

// Configurações, Acessos (card of step C, C3.14 and C3.15).

const server = hubServer()
const BASE = `*/api/companies/${COMPANY.id}`
const COMPRAS = 'c'.repeat(32)
const GIL = { personId: 'person-gil', name: 'Gil Souza', email: 'gil@example.test', role: 'member' }
const MATRIZ = connection()
const NOTAS = lakeTable()

type Grants = unknown[]

function accessHub(
  role: string,
  grants: Grants | (() => Response) = [],
  apps: { projectId: string; name: string; connectionIds: string[]; tableIds: string[] }[] = [],
) {
  const sent: [string, unknown][] = []
  server.use(
    sessionRead(() => ANA),
    ...companyRead({
      role,
      members: [
        memberView({ personId: ANA.id, name: ANA.name, email: ANA.email, role: 'owner' }),
        memberView(GIL),
      ],
    }),
    http.get(`${BASE}/teams`, () =>
      HttpResponse.json(
        listTeams.success.body.parse({ teams: [{ id: COMPRAS, name: 'Compras', members: [] }] }),
      ),
    ),
    http.get(`${BASE}/connections`, () =>
      HttpResponse.json(
        listConnections.success.body.parse({
          connectors: [KIT_SANKHYA],
          connections: [MATRIZ],
          mayManage: true,
        }),
      ),
    ),
    http.get(`${BASE}/lake-tables`, () => HttpResponse.json([NOTAS])),
    http.get(`${BASE}/data/treated`, () =>
      HttpResponse.json(listOf({ tables: [notas(), venda()] })),
    ),
    http.get(`${BASE}/data-grants`, () =>
      typeof grants === 'function'
        ? grants()
        : HttpResponse.json(listDataGrants.success.body.parse({ targets: grants, apps })),
    ),
    http.put(`${BASE}/data-grants/:what`, async ({ params, request }) => {
      sent.push([String(params.what), await request.json()])
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return sent
}

function open() {
  const path = `/companies/${COMPANY.id}/settings/access`
  return render(
    <Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [path] }))} />,
  )
}

async function choose(label: string, option: string) {
  fireEvent.click(await screen.findByRole('combobox', { name: label }))
  const item = await screen.findByRole('option', { name: option })
  for (const event of [
    fireEvent.pointerDown,
    fireEvent.mouseDown,
    fireEvent.pointerUp,
    fireEvent.mouseUp,
    fireEvent.click,
  ])
    event(item)
}

const NO_LAKE = { bronze: { kind: 'NONE' }, silver: { kind: 'NONE' }, gold: { kind: 'NONE' } }

test('o Dono escolhe um grupo e dá ferramentas de um sistema e tabelas do lago', async () => {
  const sent = accessHub('owner')
  open()
  expect(
    await screen.findByText(
      'Só o Dono e os administradores usam os sistemas e os dados. Escolha um grupo para começar.',
    ),
  ).toBeTruthy()
  await choose('Grupo ou pessoa', 'Compras')

  const matriz = within(await screen.findByRole('region', { name: 'Matriz' }))
  expect(matriz.getByRole('button', { name: 'Salvar o acesso a Matriz' })).toHaveProperty(
    'disabled',
    true,
  )
  await choose('Acesso a Matriz', 'Escolher ferramentas')
  fireEvent.click(matriz.getByRole('checkbox', { name: 'Pedidos' }))
  fireEvent.click(matriz.getByRole('checkbox', { name: 'Lançar pedido' }))
  fireEvent.click(matriz.getByRole('button', { name: 'Salvar o acesso a Matriz' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(await screen.findByText('Acesso salvo.')).toBeTruthy()

  await choose('Acesso à camada Bronze', 'Escolher tabelas')
  await choose('Acesso à camada Ouro', 'A camada inteira')
  const dados = within(screen.getByRole('region', { name: 'Dados' }))
  fireEvent.click(dados.getByRole('checkbox', { name: 'Notas e pedidos' }))
  fireEvent.click(dados.getByRole('button', { name: 'Salvar o acesso aos dados' }))
  await waitFor(() => expect(sent).toHaveLength(2))

  const to = { kind: 'TEAM', teamId: COMPRAS }
  expect(sent).toEqual([
    [
      'connection',
      {
        to,
        connectionId: MATRIZ.id,
        access: { kind: 'TOOLS', operations: ['pedidos', 'lancarPedido'] },
      },
    ],
    [
      'lake',
      {
        to,
        lake: {
          ...NO_LAKE,
          bronze: { kind: 'TABLES', tables: [NOTAS.id] },
          gold: { kind: 'LAYER' },
        },
      },
    ],
  ])
})

test('o que já foi dado volta marcado, e a ferramenta que saiu do kit se tira', async () => {
  const sent = accessHub('admin', [
    {
      to: { kind: 'PERSON', personId: GIL.personId },
      connections: [
        { connectionId: MATRIZ.id, access: { kind: 'TOOLS', operations: ['pedidos', 'sumiu'] } },
      ],
      lake: { ...NO_LAKE, gold: { kind: 'MODELS', models: [MODEL_ID] } },
    },
  ])
  open()
  await choose('Grupo ou pessoa', 'Gil Souza')
  const matriz = within(await screen.findByRole('region', { name: 'Matriz' }))
  expect(matriz.getByRole('checkbox', { name: 'Pedidos' }).getAttribute('aria-checked')).toBe(
    'true',
  )
  expect(matriz.getByText('Esta ferramenta não existe mais.')).toBeTruthy()
  fireEvent.click(matriz.getByRole('button', { name: 'Tirar a ferramenta sumiu' }))
  expect(matriz.queryByText('Esta ferramenta não existe mais.')).toBeNull()
  fireEvent.click(matriz.getByRole('button', { name: 'Salvar o acesso a Matriz' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.[1]).toMatchObject({ access: { kind: 'TOOLS', operations: ['pedidos'] } })
  const dados = within(screen.getByRole('region', { name: 'Dados' }))
  expect(dados.getByRole('checkbox', { name: 'venda' }).getAttribute('aria-checked')).toBe('true')
})

test('a aba por sistema e dado lista quem alcança cada ligação e cada tabela, e os apps que leem', async () => {
  const pedidos = {
    projectId: 'b'.repeat(32),
    name: 'Pedidos',
    connectionIds: [MATRIZ.id],
    tableIds: [],
  }
  // Painel reads only the lake.
  const painel = {
    projectId: 'd'.repeat(32),
    name: 'Painel',
    connectionIds: [],
    tableIds: [NOTAS.id],
  }
  accessHub(
    'owner',
    [
      {
        to: { kind: 'TEAM', teamId: COMPRAS },
        connections: [{ connectionId: MATRIZ.id, access: { kind: 'READ' } }],
        lake: { ...NO_LAKE, silver: { kind: 'LAYER' } },
      },
      {
        to: { kind: 'COMPANY' },
        connections: [],
        lake: { ...NO_LAKE, bronze: { kind: 'TABLES', tables: [NOTAS.id] } },
      },
    ],
    // Estoque reads another connection, not the Matriz.
    [
      pedidos,
      {
        projectId: 'c'.repeat(32),
        name: 'Estoque',
        connectionIds: [crypto.randomUUID()],
        tableIds: [],
      },
      painel,
    ],
  )
  open()
  fireEvent.click(await screen.findByRole('tab', { name: 'Por sistema e dado' }))
  const rows = await screen.findAllByRole('row')
  const text = rows.slice(1).map((row) => row.textContent)
  expect(text).toEqual([
    'MatrizDono e administradores, ComprasApps que leem: Pedidos',
    'Bronze · Notas e pedidosDono e administradores, Empresa todaApps que leem: Painel',
    'Prata · Notas e pedidosDono e administradores, Compras',
    'Ouro · vendaDono e administradores',
  ])
})

test('quem não administra não vê o item e o endereço responde não encontrado', async () => {
  for (const role of ['member', 'developer']) {
    accessHub(role)
    const view = open()
    const main = within(await screen.findByRole('main'))
    expect(
      await main.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
      role,
    ).toBeTruthy()
    expect(screen.queryByRole('link', { name: /Acessos/ }), role).toBeNull()
    view.unmount()
  }
})

test('a leitura que falhou diz o que houve e lê de novo', async () => {
  let reads = 0
  accessHub('owner', () => {
    reads += 1
    return refusal('DATABASE_UNAVAILABLE')
  })
  open()
  expect(await screen.findByText('Não deu para ler os acessos. Tente de novo.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Tentar de novo/ }))
  await waitFor(() => expect(reads).toBe(2))
})

for (const [language, shown, hidden, tool, picker, save] of [
  ['en', 'Sales', 'Vendas', 'Orders', 'Group or person', 'Save the access to Matriz'],
  ['pt-BR', 'Vendas', 'Sales', 'Pedidos', 'Grupo ou pessoa', 'Salvar o acesso a Matriz'],
] as const) {
  test(`os assuntos e as ferramentas de um sistema na língua da tela: ${language}`, async () => {
    await i18n.changeLanguage(language)
    accessHub('admin', [
      {
        to: { kind: 'PERSON', personId: GIL.personId },
        connections: [
          { connectionId: MATRIZ.id, access: { kind: 'TOOLS', operations: ['pedidos'] } },
        ],
        lake: NO_LAKE,
      },
    ])
    open()
    await choose(picker, 'Gil Souza')
    const matriz = within(await screen.findByRole('region', { name: 'Matriz' }))
    expect(matriz.getByRole('button', { name: save })).toBeTruthy()
    expect(matriz.getByRole('group', { name: shown })).toBeTruthy()
    expect(matriz.queryByRole('group', { name: hidden })).toBeNull()
    expect(matriz.getByRole('checkbox', { name: tool })).toBeTruthy()
    await i18n.changeLanguage('pt-BR')
  })
}
