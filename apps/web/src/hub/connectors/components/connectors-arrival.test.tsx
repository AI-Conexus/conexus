import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import {
  connectionsHub,
  fill,
  mount,
  openForm,
  openSources,
  PAGE,
  pageOf,
  viewOf,
} from '../test-hub.tsx'
import { connectionOf, GOOGLE_DRIVE, MERCADO_LIVRE, SANKHYA } from '../utils/test-fixtures.ts'
import { readyLake } from '../utils/test-lake-fixtures.ts'

const server = hubServer()

test('a volta do provedor abre "O que copiar" depois do teste', async () => {
  const connection = connectionOf({ name: 'Comercial' })
  server.use(...connectionsHub(viewOf({ connections: [connection], lake: readyLake() })).handlers)
  mount(`${pageOf(connection)}?testar=true&copiar=true`)
  const dialog = await screen.findByRole('dialog', { name: 'Ligar Sankhya' })
  expect(within(dialog).getByText('Passo 3 de 4 · O que copiar')).toBeTruthy()
})

test('quem pediu as chaves por link segue para "O que copiar" quando elas chegam', {
  timeout: 20_000,
}, async () => {
  const view = viewOf({ lake: readyLake() })
  openSources(server, view)
  const dialog = await openForm()
  fill('Comercial')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Enviar link' }))
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'X-Token' }))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Gerar o link' }))
  await within(dialog).findByText('https://hub.example.test/connection-links/segredo')
  view.connections.push(connectionOf({ name: 'Comercial' }))
  expect(
    await within(dialog).findByText('Passo 3 de 4 · O que copiar', {}, { timeout: 12_000 }),
  ).toBeTruthy()
})

function catalog() {
  const connectors = [SANKHYA, MERCADO_LIVRE, { ...GOOGLE_DRIVE, available: false }]
  server.use(...connectionsHub(viewOf({ connectors, connections: [] })).handlers)
  mount(PAGE)
}

test('o filtro "Copia para Dados" e a busca pelo tipo deixam só o que casa', async () => {
  catalog()
  expect(await screen.findByRole('link', { name: MERCADO_LIVRE.name })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Copia para Dados' }))
  expect(screen.queryByRole('link', { name: MERCADO_LIVRE.name })).toBeNull()
  expect(screen.getByRole('link', { name: 'Sankhya' })).toBeTruthy()
  cleanup()
  catalog()
  fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'ERP' } })
  expect(screen.getByRole('link', { name: 'Sankhya' })).toBeTruthy()
  expect(screen.queryByRole('link', { name: MERCADO_LIVRE.name })).toBeNull()
})

test('sem a chave do aplicativo o sistema diz "Ainda não disponível", sem botão de ligar', async () => {
  catalog()
  expect(await screen.findByText('Ainda não disponível')).toBeTruthy()
  expect(screen.queryByRole('button', { name: `Ligar ${GOOGLE_DRIVE.name}` })).toBeNull()
})
