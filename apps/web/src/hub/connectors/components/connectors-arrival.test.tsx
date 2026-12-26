import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import {
  connectionsHub,
  fill,
  mark,
  mount,
  next,
  openForm,
  openSources,
  PAGE,
  pageOf,
  toChoose,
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

test('o cartão de uma ligação com login recusado oferece "Conectar de novo"', async () => {
  const refused = connectionOf({ name: 'Matriz', state: 'NEEDS_REAUTH' })
  server.use(...connectionsHub(viewOf({ connections: [refused] })).handlers)
  mount(PAGE)
  expect(await screen.findByRole('button', { name: 'Conectar de novo' })).toBeTruthy()
})

test('fechar a janela já ligada leva à página da fonte', async () => {
  server.use(...connectionsHub(viewOf({ lake: readyLake() })).handlers)
  const router = mount(PAGE)
  const dialog = await toChoose()
  mark(dialog, 'Notas e pedidos')
  next(dialog)
  fireEvent.click(await within(dialog).findByRole('button', { name: 'Ligar e copiar agora' }))
  await within(dialog).findByText('A primeira carga começou.')
  // The window's own close and the step's button say the same.
  const [close] = within(dialog).getAllByRole('button', { name: 'Fechar' })
  if (!close) throw new Error('no way to close')
  fireEvent.click(close)
  await waitFor(() => expect(router.state.location.pathname).toMatch(/\/data\/sources\/.+/))
})

test('um conector inventado passa pelo catálogo, pela sua página, pela janela e pela ligação', async () => {
  const made = { ...SANKHYA, id: 'inventado', name: 'Sistema Inventado' }
  const connection = connectionOf({ connector: 'inventado', name: 'Uma ligação' })
  server.use(...connectionsHub(viewOf({ connectors: [made], connections: [] })).handlers)
  mount(PAGE)
  fireEvent.click(await screen.findByRole('link', { name: 'Sistema Inventado' }))
  expect(await screen.findByRole('heading', { name: 'Sistema Inventado', level: 1 })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Ligar Sistema Inventado' }))
  expect(await screen.findByRole('dialog', { name: 'Ligar Sistema Inventado' })).toBeTruthy()
  cleanup()
  server.use(...connectionsHub(viewOf({ connectors: [made], connections: [connection] })).handlers)
  mount(pageOf(connection))
  expect(await screen.findByRole('heading', { name: 'Uma ligação', level: 1 })).toBeTruthy()
  expect(screen.getByText('Sistema Inventado · ERP')).toBeTruthy()
})
