import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { accessHub, choose, GIL, NO_LAKE, NOTAS, openAccess, vendasWorld } from '../test-hub.tsx'

// Por grupo ou pessoa: each layer's tree of folders and tables to mark (#2147, criterion 20).

const server = hubServer()
const VENDAS_TEAM = 'v'.repeat(32)
const GIL_TO = { kind: 'PERSON', personId: GIL.personId }

async function prataOf(person = 'Gil Souza') {
  await choose('Grupo ou pessoa', person)
  await choose('Acesso à camada Prata', 'Escolher tabelas')
  return within(await screen.findByRole('list', { name: 'Prata' }))
}

function stateOf(box: HTMLElement) {
  return [box.getAttribute('aria-checked'), box.hasAttribute('data-disabled')]
}

async function saved(sent: [string, unknown][]) {
  fireEvent.click(screen.getByRole('button', { name: 'Salvar o acesso aos dados' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  return Object(sent[0]?.[1]).lake.silver.access
}

test('marcar a pasta marca o que está dentro', async () => {
  const sent = accessHub(server, 'owner', [], [], vendasWorld())
  openAccess()
  const prata = await prataOf()
  fireEvent.click(prata.getByRole('checkbox', { name: 'Metas' }))
  expect(prata.getByRole('checkbox', { name: 'vendas' }).getAttribute('aria-checked')).toBe('mixed')
  fireEvent.click(prata.getByRole('checkbox', { name: 'Notas e pedidos' }))
  fireEvent.click(prata.getByRole('checkbox', { name: 'vendas' }))
  expect(stateOf(prata.getByRole('checkbox', { name: 'Pedidos' }))).toEqual(['true', true])
  expect(stateOf(prata.getByRole('checkbox', { name: 'norte' }))).toEqual(['true', true])
  expect(prata.getAllByText('pela pasta vendas')).toHaveLength(3)
  expect(await saved(sent)).toEqual({ kind: 'FOLDERS', folders: ['vendas'], tables: [NOTAS.id] })
})

test('tirar a última pasta manda as tabelas', async () => {
  const grants = [
    {
      to: GIL_TO,
      connections: [],
      lake: { ...NO_LAKE, silver: { kind: 'FOLDERS', folders: ['vendas'], tables: [NOTAS.id] } },
    },
  ]
  const sent = accessHub(server, 'owner', grants, [], vendasWorld())
  openAccess()
  await choose('Grupo ou pessoa', 'Gil Souza')
  const prata = within(await screen.findByRole('list', { name: 'Prata' }))
  fireEvent.click(prata.getByRole('checkbox', { name: 'vendas' }))
  expect(await saved(sent)).toEqual({ kind: 'TABLES', tables: [NOTAS.id] })
})

test('o que o grupo dá aparece dado e não vai junto', async () => {
  const grants = [
    {
      to: { kind: 'TEAM', teamId: VENDAS_TEAM },
      connections: [],
      lake: { ...NO_LAKE, silver: { kind: 'FOLDERS', folders: ['vendas'], tables: [] } },
    },
    { to: { kind: 'COMPANY' }, connections: [], lake: { ...NO_LAKE, gold: { kind: 'LAYER' } } },
  ]
  const teams = [
    { id: VENDAS_TEAM, name: 'Vendas', members: [{ personId: GIL.personId, name: GIL.name }] },
  ]
  const sent = accessHub(server, 'owner', grants, [], { ...vendasWorld(), teams })
  openAccess()
  const prata = await prataOf()
  expect(stateOf(prata.getByRole('checkbox', { name: 'vendas' }))).toEqual(['true', true])
  expect(prata.getAllByText('pelo grupo Vendas')).toHaveLength(4)
  await choose('Acesso à camada Ouro', 'Escolher tabelas')
  const ouro = within(await screen.findByRole('list', { name: 'Ouro' }))
  expect(stateOf(ouro.getByRole('checkbox', { name: 'venda' }))).toEqual(['true', true])
  expect(ouro.getByText('pela empresa toda')).toBeTruthy()
  await choose('Acesso à camada Ouro', 'Nada')
  fireEvent.click(prata.getByRole('checkbox', { name: 'Notas e pedidos' }))
  expect(await saved(sent)).toEqual({ kind: 'TABLES', tables: [NOTAS.id] })
})
