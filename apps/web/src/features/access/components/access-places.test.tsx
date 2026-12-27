import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { MODEL_ID, notas, venda } from '../../transformation/test-hub.tsx'
import {
  accessHub,
  COMPRAS,
  choose,
  GIL,
  NO_LAKE,
  NOTAS,
  openAccess,
  rowTexts,
  vendasWorld,
} from '../test-hub.tsx'

// Configurações, Acessos by place: the tree of places, who reads each and where it comes from (#2147).

const server = hubServer()

function current() {
  const places = within(screen.getByRole('navigation', { name: 'Onde dar acesso' }))
  return places.getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page')
}

test('o endereço abre a aba e o lugar', async () => {
  accessHub(server, 'owner', [], [], vendasWorld())
  const view = openAccess('?tab=resource&layer=silver&folder=vendas')
  expect(await screen.findByRole('heading', { name: 'Quem lê Prata › vendas' })).toBeTruthy()
  expect(current().map((link) => link.textContent)).toEqual(['vendas'])
  view.unmount()

  accessHub(server, 'owner', [], [], vendasWorld())
  // A folder that is not there never becomes its layer.
  const view2 = openAccess('?tab=resource&layer=silver&folder=compras')
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Isto mudou depois que você abriu. Sua alteração não foi salva.',
  )
  expect(screen.queryByRole('heading', { name: 'Quem lê Prata' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Dar acesso' })).toBeNull()
  expect(current()).toEqual([])
  view2.unmount()

  accessHub(server, 'owner', [], [], vendasWorld())
  openAccess('?tab=resource&layer=prata')
  expect(await screen.findByRole('heading', { name: 'Quem lê Bronze' })).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a árvore de lugares', async () => {
  accessHub(server, 'owner', [], [], vendasWorld())
  openAccess('?tab=resource&layer=bronze&folder=sankhya')
  const places = within(await screen.findByRole('navigation', { name: 'Onde dar acesso' }))
  expect(places.getAllByRole('link').map((link) => link.textContent)).toEqual([
    'Bronze',
    'Sankhya',
    'Prata',
    'sankhya',
    'vendas',
    'norte',
    'Ouro',
  ])
  expect(rowTexts()).toContain('MatrizDono e administradores')
  expect(
    await screen.findByText('Tudo o que está dentro, inclusive o que chegar depois.'),
  ).toBeTruthy()
})

test('a tabela do endereço fica na sua camada e pasta, não depois de Ouro', async () => {
  accessHub(server, 'owner', [], [], vendasWorld())
  const silver = openAccess('?tab=resource&layer=silver&table=vendas__norte__metas')
  const prata = within(await screen.findByRole('navigation', { name: 'Onde dar acesso' }))
  await screen.findByRole('heading', { name: 'Quem lê Prata › vendas › norte › Metas' })
  expect(prata.getAllByRole('link').map((link) => link.textContent)).toEqual([
    'Bronze',
    'Sankhya',
    'Prata',
    'sankhya',
    'vendas',
    'norte',
    'Metas',
    'Ouro',
  ])
  expect(current().map((link) => link.textContent)).toEqual(['Metas'])
  silver.unmount()

  accessHub(server, 'owner', [], [], vendasWorld())
  const bronze = openAccess('?tab=resource&layer=bronze&table=sankhya__notas')
  await screen.findByRole('heading', { name: /^Quem lê Bronze › / })
  const places = within(screen.getByRole('navigation', { name: 'Onde dar acesso' }))
  expect(places.getAllByRole('link').map((link) => link.textContent)).toEqual([
    'Bronze',
    'Sankhya',
    'Notas e pedidos',
    'Prata',
    'sankhya',
    'vendas',
    'norte',
    'Ouro',
  ])
  bronze.unmount()
})

test('De onde vem leva ao lugar', async () => {
  accessHub(
    server,
    'owner',
    [
      {
        to: { kind: 'PERSON', personId: GIL.personId },
        connections: [],
        lake: { ...NO_LAKE, silver: { kind: 'FOLDERS', folders: ['vendas'], tables: [] } },
      },
    ],
    [],
    vendasWorld(),
  )
  openAccess('?tab=resource&layer=silver&table=vendas__norte__metas')
  expect(
    await screen.findByRole('heading', { name: 'Quem lê Prata › vendas › norte › Metas' }),
  ).toBeTruthy()
  expect(await screen.findByText('Esta tabela.')).toBeTruthy()
  expect(rowTexts()).toContain('Gil SouzaLêHerdado de Prata › vendas')
  expect(rowTexts()).toContain('Empresa todaNão lêNinguém marcou')
  fireEvent.click(screen.getByRole('link', { name: 'Herdado de Prata › vendas' }))
  expect(await screen.findByRole('heading', { name: 'Quem lê Prata › vendas' })).toBeTruthy()
  expect(rowTexts()).toContain('Gil SouzaLêMarcado aquiTirar')
})

test('dar a pasta a uma pessoa e ver o herdado nas tabelas', async () => {
  const sent = accessHub(server, 'owner', [], [], vendasWorld())
  openAccess()
  await choose('Grupo ou pessoa', 'Gil Souza')
  await choose('Acesso à camada Prata', 'Escolher tabelas')
  const prata = within(await screen.findByRole('list', { name: 'Prata' }))
  fireEvent.click(prata.getByRole('checkbox', { name: 'vendas' }))
  const pedidos = prata.getByRole('checkbox', { name: 'Pedidos' })
  expect([pedidos.getAttribute('aria-checked'), pedidos.hasAttribute('data-disabled')]).toEqual([
    'true',
    true,
  ])
  expect(prata.getAllByText('pela pasta vendas')).toHaveLength(3)
  fireEvent.click(screen.getByRole('button', { name: 'Salvar o acesso aos dados' }))
  await waitFor(() => expect(sent).toHaveLength(1))

  fireEvent.click(screen.getByRole('tab', { name: 'Por sistema e dado' }))
  const places = within(await screen.findByRole('navigation', { name: 'Onde dar acesso' }))
  fireEvent.click(places.getByRole('link', { name: 'vendas' }))
  fireEvent.click(await screen.findByRole('link', { name: 'Prata · Pedidos' }))
  expect(
    await screen.findByRole('heading', { name: 'Quem lê Prata › vendas › Pedidos' }),
  ).toBeTruthy()
  await waitFor(() => expect(rowTexts()).toContain('Gil SouzaLêHerdado de Prata › vendas'))
})

test('Tirar só no marcado aqui', async () => {
  const gil = { kind: 'PERSON', personId: GIL.personId }
  const sent = accessHub(
    server,
    'owner',
    [
      {
        to: gil,
        connections: [],
        lake: {
          ...NO_LAKE,
          silver: { kind: 'FOLDERS', folders: ['vendas'], tables: [] },
          gold: { kind: 'MODELS', models: [MODEL_ID] },
        },
      },
      { to: { kind: 'COMPANY' }, connections: [], lake: { ...NO_LAKE, silver: { kind: 'LAYER' } } },
    ],
    [],
    vendasWorld(),
  )
  openAccess('?tab=resource&layer=silver&folder=vendas')
  await screen.findByRole('heading', { name: 'Quem lê Prata › vendas' })
  expect(rowTexts()).toContain('Empresa todaLêHerdado de Prata')
  expect(
    screen
      .getAllByRole('button', { name: /^Tirar o acesso/ })
      .map((one) => one.getAttribute('aria-label')),
  ).toEqual(['Tirar o acesso de Gil Souza a Prata › vendas'])
  fireEvent.click(
    screen.getByRole('button', { name: 'Tirar o acesso de Gil Souza a Prata › vendas' }),
  )
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]).toEqual([
    'lake',
    {
      to: gil,
      place: { kind: 'FOLDER', layer: 'silver', folder: 'vendas' },
      from: { silver: { kind: 'FOLDERS', folders: ['vendas'], tables: [] } },
      set: { silver: { kind: 'NONE' } },
    },
  ])
  await waitFor(() => expect(rowTexts()).toContain('Gil SouzaLêPela empresa toda, em Prata'))
})

test('uma tabela da Prata movida continua em Acessos', async () => {
  const moved = notas({ name: 'vendas__notas' })
  const world = {
    treated: [moved, venda()],
    folders: { silver: [{ path: 'vendas', tables: ['vendas__notas'] }] },
  }
  const grants = [
    {
      to: { kind: 'TEAM', teamId: COMPRAS },
      connections: [],
      lake: { ...NO_LAKE, silver: { kind: 'TABLES', tables: [NOTAS.id] } },
    },
  ]
  accessHub(server, 'owner', grants, [], world)
  const view = openAccess('?tab=resource&layer=silver&folder=vendas')
  await screen.findByRole('heading', { name: 'Quem lê Prata › vendas' })
  expect(rowTexts()).toContain('Prata · Notas e pedidosDono e administradores, Compras')
  view.unmount()

  accessHub(server, 'owner', grants, [], world)
  openAccess()
  await choose('Grupo ou pessoa', 'Compras')
  const prata = within(await screen.findByRole('list', { name: 'Prata' }))
  expect(
    prata.getByRole('checkbox', { name: 'Notas e pedidos' }).getAttribute('aria-checked'),
  ).toBe('true')
})

test('quem lê pelo papel, o dono, não aparece também como pessoa, nem no diálogo Dar acesso', async () => {
  accessHub(server, 'owner', [], [], vendasWorld())
  openAccess('?tab=resource&layer=silver&folder=vendas')
  await screen.findByRole('heading', { name: 'Quem lê Prata › vendas' })
  expect(rowTexts()).toContain('Gil SouzaNão lêNinguém marcou')
  expect(rowTexts().filter((row) => row.startsWith('Ana Lima'))).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Dar acesso' }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.getByRole('checkbox', { name: 'Gil Souza' })).toBeTruthy()
  expect(dialog.queryByRole('checkbox', { name: 'Ana Lima' })).toBeNull()
})

test('na árvore de lugares, a tabela do endereço está dentro do item da sua pasta', async () => {
  accessHub(server, 'owner', [], [], vendasWorld())
  openAccess('?tab=resource&layer=silver&table=vendas__norte__metas')
  const places = within(await screen.findByRole('navigation', { name: 'Onde dar acesso' }))
  const table = await places.findByRole('link', { name: 'Metas' })
  const folder = table.closest('ul')?.closest('li')
  expect(folder?.querySelector(':scope > a')?.textContent).toBe('norte')
})
