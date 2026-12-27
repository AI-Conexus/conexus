import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { delay, HttpResponse, http } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { EDGE_CUT_MS } from '../api/queries.ts'
import type { View } from '../test-hub.tsx'
import { connectionsHub, mount, openSources, pageOf, viewOf } from '../test-hub.tsx'
import { connectionOf } from '../utils/test-fixtures.ts'

const server = hubServer()

const NOTICE =
  'O desligamento ainda não terminou. Nada novo roda nesta ligação. Se demorar, toque em Desligar de novo.'
const LEAVING = connectionOf({ state: 'REMOVING', testedAt: null, testedBy: null })

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function openUnlink() {
  fireEvent.click(await screen.findByRole('button', { name: 'Mais ações' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Desligar' }))
  const dialog = within(await screen.findByRole('alertdialog'))
  const button = dialog.getByRole('button', { name: 'Desligar' })
  await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false))
  return button
}

test('a página de uma ligação "Desligando" diz o estado e o aviso, e relê até ela sumir', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const view = viewOf({ connections: [LEAVING] })
  openSources(server, view, undefined, pageOf(LEAVING))
  expect(await screen.findByText(NOTICE)).toBeTruthy()
  expect(screen.getByText('Desligando')).toBeTruthy()

  view.connections = []
  await vi.advanceTimersByTimeAsync(5_000)

  expect(await screen.findByText('Essa integração foi desligada.')).toBeTruthy()
  expect(screen.queryByText(NOTICE)).toBeNull()
})

test('a lista relê sozinha até a ligação "Desligando" sumir', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const view = viewOf({ connections: [LEAVING] })
  openSources(server, view, undefined, `/${COMPANY.nickname}/data/sources`)
  expect(await screen.findByText('Desligando')).toBeTruthy()

  view.connections = []
  await vi.advanceTimersByTimeAsync(5_000)

  await waitFor(() => expect(screen.queryByText('Desligando')).toBeNull())
})

test('a página da fonte em Dados diz "Desligando" e relê até a ligação sumir', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const view = viewOf({ connections: [LEAVING] })
  openSources(server, view, undefined, pageOf(LEAVING))
  expect(await screen.findByText('Desligando')).toBeTruthy()

  view.connections = []
  await vi.advanceTimersByTimeAsync(5_000)

  expect(await screen.findByText('Essa integração foi desligada.')).toBeTruthy()
})

/** The browser's own deadlines, caught, so the test ends the one the edge would cut. */
function deadlines() {
  const taken: AbortController[] = []
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const controller = new AbortController()
    if (ms === EDGE_CUT_MS) taken.push(controller)
    return controller.signal
  })
  return () => {
    for (const each of taken) each.abort(new DOMException('', 'TimeoutError'))
  }
}

/** A Desligar the Hub goes on with and never answers in time; `then` is what the Hub holds after. */
function unanswered(view: View, then: () => void) {
  const hub = connectionsHub(view)
  const asked = Promise.withResolvers<void>()
  server.use(
    http.delete('*/api/companies/:companyId/connections/:connectionId', async () => {
      then()
      asked.resolve()
      await delay('infinite')
      return HttpResponse.error()
    }),
    ...hub.handlers,
  )
  return asked.promise
}

test('passado o prazo do navegador, a página mostra "Desligando", não "Não confirmamos o desligamento"', async () => {
  const cut = deadlines()
  const connection = connectionOf()
  const view = viewOf({ connections: [connection] })
  const asked = unanswered(view, () => {
    view.connections = [{ ...connection, state: 'REMOVING' }]
  })
  mount(pageOf(connection))
  fireEvent.click(await openUnlink())
  await asked

  cut()

  expect(await screen.findByText(NOTICE)).toBeTruthy()
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(screen.queryByText(/Não confirmamos/)).toBeNull()
})

test('um Testar feito antes não esconde o "Desligando" que veio depois', async () => {
  const connection = connectionOf()
  const view = viewOf({ connections: [connection] })
  openSources(server, view, undefined, pageOf(connection))
  // After the Hub's own handlers, so this one answers the Desligar.
  server.use(
    http.delete('*/api/companies/:companyId/connections/:connectionId', () => {
      view.connections = view.connections.map((one) => ({ ...one, state: 'REMOVING' as const }))
      return refusal('COPY_AWS_UNAVAILABLE')
    }),
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Testar' }))
  expect(await screen.findByText('Ligado e funcionando.')).toBeTruthy()

  fireEvent.click(await openUnlink())

  expect(await screen.findByText(NOTICE)).toBeTruthy()
  expect(screen.getByText('Desligando')).toBeTruthy()
})
