import { focusManager } from '@tanstack/react-query'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { MODEL_ID } from '../../transformation/test-hub.tsx'
import { accessHub, BRUNO, GIL, NO_LAKE, openAccess, rowTexts, vendasWorld } from '../test-hub.tsx'

// Dar acesso to a place, from "Quem lê" (#2147, criterion 22).

const server = hubServer()
const VENDAS_TEAM = 'v'.repeat(32)
const BRUNO_TO = { kind: 'PERSON', personId: BRUNO.personId }
const VENDAS_FOLDER = { kind: 'FOLDERS', folders: ['vendas'], tables: [] }
const VENDAS_PLACE = { kind: 'FOLDER', layer: 'silver', folder: 'vendas' }

function vendasHub(writes: (() => Response)[] = []) {
  const grants = [
    {
      to: { kind: 'TEAM', teamId: VENDAS_TEAM },
      connections: [],
      lake: { ...NO_LAKE, silver: VENDAS_FOLDER },
    },
    {
      to: BRUNO_TO,
      connections: [],
      lake: { ...NO_LAKE, gold: { kind: 'MODELS', models: [MODEL_ID] } },
    },
  ]
  const teams = [
    { id: VENDAS_TEAM, name: 'Vendas', members: [{ personId: GIL.personId, name: GIL.name }] },
  ]
  return accessHub(server, 'owner', grants, [], { ...vendasWorld(), teams, bruno: true, writes })
}

async function dialog() {
  await screen.findByRole('heading', { name: 'Quem lê Prata › vendas' })
  fireEvent.click(screen.getByRole('button', { name: 'Dar acesso' }))
  return within(await screen.findByRole('dialog', { name: 'Dar acesso a Prata › vendas' }))
}

test('Dar acesso a vendas', async () => {
  const sent = vendasHub()
  openAccess('?tab=resource&layer=silver&folder=vendas')
  const opened = await dialog()
  expect(
    opened.getByText('Quem marcar aqui lê tudo o que está dentro, inclusive o que chegar depois.'),
  ).toBeTruthy()
  const gil = opened.getByRole('checkbox', { name: 'Gil Souza' })
  expect([gil.getAttribute('aria-checked'), gil.hasAttribute('data-disabled')]).toEqual([
    'true',
    true,
  ])
  expect(opened.getByText('já lê pelo grupo Vendas')).toBeTruthy()
  expect(opened.getByText('já marcado aqui')).toBeTruthy()
  const give = opened.getByRole('button', { name: 'Dar acesso' })
  expect(give).toHaveProperty('disabled', true)
  fireEvent.click(opened.getByRole('checkbox', { name: 'Bruno Reis' }))
  fireEvent.click(opened.getByRole('checkbox', { name: 'Empresa toda' }))
  fireEvent.click(give)
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent).toEqual([
    [
      'lake',
      {
        to: { kind: 'COMPANY' },
        place: VENDAS_PLACE,
        from: { silver: NO_LAKE.silver },
        set: { silver: VENDAS_FOLDER },
      },
    ],
    [
      'lake',
      {
        to: BRUNO_TO,
        place: VENDAS_PLACE,
        from: { silver: NO_LAKE.silver },
        set: { silver: VENDAS_FOLDER },
      },
    ],
  ])
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(rowTexts()).toContain('Bruno ReisLêMarcado aquiTirar'))
})

test('a recusa do segundo diz a frase e o primeiro fica dado', async () => {
  const sent = vendasHub([
    () => new Response(null, { status: 204 }),
    () => refusal('DATA_GRANT_TARGET_GONE'),
  ])
  openAccess('?tab=resource&layer=silver&folder=vendas')
  const opened = await dialog()
  fireEvent.click(opened.getByRole('checkbox', { name: 'Empresa toda' }))
  fireEvent.click(opened.getByRole('checkbox', { name: 'Bruno Reis' }))
  fireEvent.click(opened.getByRole('button', { name: 'Dar acesso' }))
  expect(await opened.findByText(/Essa pessoa ou esse grupo não existe mais/)).toBeTruthy()
  expect(sent).toHaveLength(2)
  const company = opened.getByRole('checkbox', { name: 'Empresa toda' })
  await waitFor(() => expect(company.hasAttribute('data-disabled')).toBe(true))
  expect(opened.getAllByText('já marcado aqui')).toHaveLength(2)
  expect(opened.getByRole('checkbox', { name: 'Bruno Reis' }).getAttribute('aria-checked')).toBe(
    'true',
  )
})

const CHANGED = 'Isto mudou depois que você abriu. Sua alteração não foi salva.'

afterEach(() => {
  focusManager.setFocused(undefined)
  vi.useRealTimers()
})

type Lake = ReturnType<typeof vendasWorld>

/** The page reads the lake again, as it does when the person comes back to the tab. */
function readAgain() {
  // What a screen read stays fresh for a second: the person comes back after that.
  vi.setSystemTime(Date.now() + 60_000)
  focusManager.setFocused(false)
  focusManager.setFocused(true)
}

function rename(world: Lake, names: Record<string, string>) {
  world.treated = world.treated?.map((table) => {
    const to = names[String(Object(table).name)]
    return to === undefined ? table : { ...Object(table), name: to }
  })
}

const MOVED = { vendas__pedidos: 'sankhya__pedidos' }

test.each<[string, (world: Lake) => void, string]>([
  ['movida', (world) => rename(world, MOVED), 'Quem lê Prata › sankhya › Pedidos'],
  [
    'que saiu do lago',
    (world) => {
      world.treated = world.treated?.filter((table) => Object(table).name !== 'vendas__pedidos')
    },
    'Quem lê Prata',
  ],
])(
  'a tabela %s com a janela aberta: o alvo não muda, o marcado fica e nada é gravado',
  async (_, change, then) => {
    const world = { ...vendasWorld(), bruno: true }
    const sent = accessHub(server, 'owner', [], [], world)
    openAccess('?tab=resource&layer=silver&table=vendas__pedidos')
    await screen.findByRole('heading', { name: 'Quem lê Prata › vendas › Pedidos' })
    fireEvent.click(screen.getByRole('button', { name: 'Dar acesso' }))
    const title = { name: 'Dar acesso a Prata › vendas › Pedidos' }
    const opened = within(await screen.findByRole('dialog', title))
    fireEvent.click(opened.getByRole('checkbox', { name: 'Bruno Reis' }))

    change(world)
    readAgain()

    expect((await opened.findByRole('alert')).textContent).toBe(CHANGED)
    expect(screen.getByRole('dialog', title)).toBeTruthy()
    const bruno = opened.getByRole('checkbox', { name: 'Bruno Reis' })
    expect(bruno.getAttribute('aria-checked')).toBe('true')
    expect(opened.getByRole('button', { name: 'Dar acesso' })).toHaveProperty('disabled', true)

    fireEvent.click(opened.getByRole('button', { name: 'Ver como está agora' }))
    await screen.findByRole('heading', { name: then })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(sent).toEqual([])
  },
)

test.each<[string, string, (world: Lake) => void]>([
  ['a tabela movida', 'table=vendas__pedidos', (world) => rename(world, MOVED)],
  [
    'outra tabela com o mesmo nome',
    'table=vendas__pedidos',
    (world) => rename(world, { ...MOVED, vendas__norte__metas: 'vendas__pedidos' }),
  ],
  [
    'a pasta que sumiu',
    'folder=vendas__norte',
    (world) => {
      world.folders = { silver: [{ path: 'vendas', tables: ['vendas__pedidos'] }] }
      rename(world, { vendas__norte__metas: 'vendas__metas' })
    },
  ],
])('o lugar aberto nunca vira outro: %s', async (_, at, change) => {
  // Bruno holds the whole layer: the layer's page would offer "Tirar" for it.
  const world = { ...vendasWorld(), bruno: true }
  const lake = { ...NO_LAKE, silver: { kind: 'LAYER' } }
  accessHub(server, 'owner', [{ to: BRUNO_TO, connections: [], lake }], [], world)
  openAccess(`?tab=resource&layer=silver&${at}`)
  await screen.findByRole('button', { name: 'Dar acesso' })

  change(world)
  readAgain()

  expect((await screen.findByRole('alert')).textContent).toBe(CHANGED)
  expect(screen.queryByRole('button', { name: 'Dar acesso' })).toBeNull()
  expect(screen.queryByRole('button', { name: /^Tirar/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Ver como está agora' })).toBeTruthy()
})

test('com a releitura falhada antes da recusa, um toque em Ver como está agora basta', async () => {
  const world = { ...vendasWorld(), bruno: true, writes: [() => refusal('WRITE_STALE')] }
  accessHub(server, 'owner', [], [], world)
  openAccess('?tab=resource&layer=silver&table=vendas__pedidos')
  await screen.findByRole('heading', { name: 'Quem lê Prata › vendas › Pedidos' })
  fireEvent.click(screen.getByRole('button', { name: 'Dar acesso' }))
  const title = { name: 'Dar acesso a Prata › vendas › Pedidos' }
  const opened = within(await screen.findByRole('dialog', title))
  fireEvent.click(opened.getByRole('checkbox', { name: 'Bruno Reis' }))

  rename(world, MOVED)
  // The lake's read is out through the refusal, and back when the person taps.
  let down = true
  server.use(http.get('*/data/treated', () => (down ? refusal('DATABASE_UNAVAILABLE') : undefined)))
  readAgain()
  fireEvent.click(opened.getByRole('button', { name: 'Dar acesso' }))
  const see = await opened.findByRole('button', { name: 'Ver como está agora' })
  down = false
  fireEvent.click(see)

  await screen.findByRole('heading', { name: 'Quem lê Prata › sankhya › Pedidos' })
  expect(screen.queryByRole('dialog')).toBeNull()
})
