import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { MODEL_ID } from '../../treatment/test-hub.tsx'
import { accessHub, BRUNO, GIL, NO_LAKE, openAccess, rowTexts, vendasWorld } from '../test-hub.tsx'

// Dar acesso to a place, from "Quem lê" (#2147, criterion 22).

const server = hubServer()
const VENDAS_TEAM = 'v'.repeat(32)
const BRUNO_TO = { kind: 'PERSON', personId: BRUNO.personId }
const VENDAS_FOLDER = { kind: 'FOLDERS', folders: ['vendas'], tables: [] }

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
        from: { silver: NO_LAKE.silver },
        set: { silver: VENDAS_FOLDER },
      },
    ],
    ['lake', { to: BRUNO_TO, from: { silver: NO_LAKE.silver }, set: { silver: VENDAS_FOLDER } }],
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
