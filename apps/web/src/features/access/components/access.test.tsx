import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { i18n } from '../../../platform/i18n.ts'
import { hubServer, pageMain, refusal } from '../../../platform/test-hub.tsx'
import { MODEL_ID } from '../../transformation/test-hub.tsx'
import {
  accessHub,
  COMPRAS,
  choose,
  GIL,
  MATRIZ,
  NO_LAKE,
  NOTAS,
  openAccess,
  rowTexts,
} from '../test-hub.tsx'

// Configurações, Acessos (card of step C, C3.14 and C3.15).

const server = hubServer()

test('o Dono escolhe um grupo e dá ferramentas de um sistema e tabelas do lago', async () => {
  const sent = accessHub(server, 'owner')
  openAccess()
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
        from: { access: { kind: 'NONE' } },
        set: { access: { kind: 'TOOLS', operations: ['pedidos', 'lancarPedido'] } },
      },
    ],
    [
      'lake',
      {
        to,
        place: { kind: 'LAKE' },
        // Prata was not touched, so it is not sent.
        from: { bronze: NO_LAKE.bronze, gold: NO_LAKE.gold },
        set: { bronze: { kind: 'TABLES', tables: [NOTAS.id] }, gold: { kind: 'LAYER' } },
      },
    ],
  ])
})

test('o que já foi dado volta marcado, e a ferramenta que saiu do kit se tira', async () => {
  const sent = accessHub(server, 'admin', [
    {
      to: { kind: 'PERSON', personId: GIL.personId },
      connections: [
        { connectionId: MATRIZ.id, access: { kind: 'TOOLS', operations: ['pedidos', 'sumiu'] } },
      ],
      lake: { ...NO_LAKE, gold: { kind: 'MODELS', models: [MODEL_ID] } },
    },
  ])
  openAccess()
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
  expect(sent[0]?.[1]).toMatchObject({
    set: { access: { kind: 'TOOLS', operations: ['pedidos'] } },
  })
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
    server,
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
  openAccess()
  fireEvent.click(await screen.findByRole('tab', { name: 'Por sistema e dado' }))
  await screen.findByRole('navigation', { name: 'Onde dar acesso' })
  expect(rowTexts()).toContain('MatrizDono e administradores, ComprasApps que leem: Pedidos')
  const places = within(screen.getByRole('navigation', { name: 'Onde dar acesso' }))
  fireEvent.click(places.getByRole('link', { name: 'Sankhya' }))
  await waitFor(() =>
    expect(rowTexts()).toContain(
      'Bronze · Notas e pedidosDono e administradores, Empresa todaApps que leem: Painel',
    ),
  )
  fireEvent.click(places.getByRole('link', { name: 'sankhya' }))
  await waitFor(() =>
    expect(rowTexts()).toContain('Prata · Notas e pedidosDono e administradores, Compras'),
  )
  fireEvent.click(places.getByRole('link', { name: 'Ouro' }))
  await waitFor(() => expect(rowTexts()).toContain('Ouro · vendaDono e administradores'))
})

test('quem não administra não vê o item e o endereço responde não encontrado', async () => {
  for (const role of ['member', 'developer']) {
    accessHub(server, role)
    const view = openAccess()
    const main = within(await pageMain())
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
  accessHub(server, 'owner', () => {
    reads += 1
    return refusal('DATABASE_UNAVAILABLE')
  })
  openAccess()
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
    accessHub(server, 'admin', [
      {
        to: { kind: 'PERSON', personId: GIL.personId },
        connections: [
          { connectionId: MATRIZ.id, access: { kind: 'TOOLS', operations: ['pedidos'] } },
        ],
        lake: NO_LAKE,
      },
    ])
    openAccess()
    await choose(picker, 'Gil Souza')
    const matriz = within(await screen.findByRole('region', { name: 'Matriz' }))
    expect(matriz.getByRole('button', { name: save })).toBeTruthy()
    expect(matriz.getByRole('group', { name: shown })).toBeTruthy()
    expect(matriz.queryByRole('group', { name: hidden })).toBeNull()
    expect(matriz.getByRole('checkbox', { name: tool })).toBeTruthy()
    await i18n.changeLanguage('pt-BR')
  })
}
