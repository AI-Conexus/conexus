import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { delay, HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { connectionsHub, mount, openIntegrations, pageOf, viewOf } from '../test-hub.tsx'
import { MATRIZ } from '../test-lake.tsx'
import { connectionOf, MERCADO_LIVRE } from '../utils/test-fixtures.ts'
import { copiedLake, readyLake } from '../utils/test-lake-fixtures.ts'

const server = hubServer()

const STORE = connectionOf({ connector: 'mercado-livre', name: 'Loja A' })
const KEYS_ONLY = 'O Conexus apaga as chaves que guardou.'
const KEYS_AND_TABLES =
  'O Conexus apaga as chaves que guardou e as tabelas desta ligação que estão no lake, copiadas e tratadas.'
const CHECKING = 'O Conexus apaga as chaves que guardou. Vendo se esta ligação tem tabelas no lake…'
const UNKNOWN =
  'O Conexus apaga as chaves que guardou. Se esta ligação tem tabelas no lake, elas também são apagadas.'

async function openUnlink() {
  fireEvent.click(await screen.findByRole('button', { name: 'Mais ações' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Desligar' }))
  const dialog = within(await screen.findByRole('alertdialog'))
  return { dialog, button: dialog.getByRole('button', { name: 'Desligar' }) }
}

test('sem a lista de cópias', async () => {
  const sent = openIntegrations(
    server,
    viewOf({ connections: [STORE], connectors: [MERCADO_LIVRE] }),
    undefined,
    pageOf(STORE),
  )
  const { dialog, button } = await openUnlink()
  expect(await dialog.findByText(KEYS_ONLY)).toBeTruthy()
  expect(dialog.queryByRole('list', { name: 'O que some' })).toBeNull()
  expect(dialog.queryByText(/cópia/)).toBeNull()
  expect(button.hasAttribute('disabled')).toBe(false)
  fireEvent.click(button)
  expect(await screen.findByRole('heading', { name: 'Integrações' })).toBeTruthy()
  expect(sent.map((one) => one.method)).toEqual(['DELETE'])
})

// Card #1849: what the window says, and whether Desligar is on, in each state of the lake read.
test.each(['24h', 'MANUAL'] as const)(
  'com cópia (%s) avisa que as tabelas saem',
  async (interval) => {
    const lake = copiedLake(['TGFCAB'], { interval })
    openIntegrations(server, viewOf({ connections: [MATRIZ], lake }), undefined, pageOf(MATRIZ))
    const { dialog, button } = await openUnlink()
    expect(await dialog.findByText(KEYS_AND_TABLES)).toBeTruthy()
    expect(button.hasAttribute('disabled')).toBe(false)
  },
)

test('sem cópia, num sistema que copia, fala só das chaves', async () => {
  const lake = readyLake()
  openIntegrations(server, viewOf({ connections: [MATRIZ], lake }), undefined, pageOf(MATRIZ))
  const { dialog, button } = await openUnlink()
  expect(await dialog.findByText(KEYS_ONLY)).toBeTruthy()
  expect(button.hasAttribute('disabled')).toBe(false)
})

test('enquanto a leitura não chega, o Desligar espera e o Cancelar funciona', async () => {
  const hub = connectionsHub(viewOf({ connections: [MATRIZ] }))
  server.use(...hub.handlers)
  server.use(
    http.get('*/api/companies/:companyId/connections/:connectionId/lake-tables', async () => {
      await delay('infinite')
      return HttpResponse.error()
    }),
  )
  mount(pageOf(MATRIZ))
  const { dialog, button } = await openUnlink()
  expect(dialog.getByText(CHECKING)).toBeTruthy()
  expect(button.hasAttribute('disabled')).toBe(true)
  fireEvent.click(dialog.getByRole('button', { name: 'Cancelar' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(hub.sent).toEqual([])
})

test('com a leitura falhada, avisa das tabelas e o Desligar funciona', async () => {
  openIntegrations(
    server,
    viewOf({ connections: [MATRIZ] }),
    { lake: () => refusal('DATABASE_UNAVAILABLE') },
    pageOf(MATRIZ),
  )
  const { dialog, button } = await openUnlink()
  expect(await dialog.findByText(UNKNOWN)).toBeTruthy()
  expect(button.hasAttribute('disabled')).toBe(false)
})
