import { CompanyId, getProject } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { Conexus, createConexus } from '../../../../main.tsx'
import { COMPANY } from '../../../../platform/fixtures.ts'
import { sentenceOfCode } from '../../../../platform/hub.ts'
import type { ProjectsView } from '../../../../platform/test-hub.tsx'
import {
  hubServer,
  PEDIDOS,
  PEDIDOS_ADDRESS,
  PEDIDOS_PREVIEW_ADDRESS,
  projectsRead,
  refusal,
} from '../../../../platform/test-hub.tsx'
import { previewChanged } from './queries.ts'

const server = hubServer()
const PROJECT = `/${COMPANY.nickname}/projects/${PEDIDOS.addressName}`
const APP = `https://${PEDIDOS_ADDRESS}`
const PREVIEW = `https://${PEDIDOS_PREVIEW_ADDRESS}`
const NO_PREVIEW = 'Ainda não há uma prévia disponível. Descreva o aplicativo para começar.'
const WEBKIT = 'O app pode não abrir aqui dentro neste navegador.'
const LOCATION = `${PREVIEW}/?pass=abc`
const APPLE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_6 like Mac OS X) AppleWebKit/605.1.15 Version/26.6 Mobile/15E148 Safari/604.1'
const ENTRY = {
  type: 'conexus-entry',
  host: 'pedidos--empresa-teste--previa',
  binding: 'b'.repeat(43),
}

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
})

/** Pedidos with the app at `appVersion`; `seen` changes what the Hub says, and `reads` counts its answers. */
function openProject(seen: Partial<ProjectsView> = {}) {
  const view = { projects: [PEDIDOS], databaseReady: true, mayDelete: true, ...seen }
  const reads = { project: 0 }
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/projects/${PEDIDOS.id}`, () => {
      reads.project += 1
    }),
    ...projectsRead(view),
  )
  const conexus = createConexus(createMemoryHistory({ initialEntries: [PROJECT] }))
  render(<Conexus conexus={conexus} />)
  return { view, reads, conexus }
}

function handoffs(location = LOCATION) {
  const bodies: unknown[] = []
  server.use(
    http.post('*/api/apps/frame-handoff', async ({ request }) => {
      bodies.push(await request.json())
      return HttpResponse.json({ location })
    }),
  )
  return bodies
}

function onAPhone() {
  vi.spyOn(globalThis, 'matchMedia').mockImplementation((media: string) =>
    Object.assign(new EventTarget(), {
      matches: true,
      media,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => true,
    }),
  )
}

function iframe() {
  const frame = screen.getByTitle('Prévia')
  if (!(frame instanceof HTMLIFrameElement)) throw new Error('the Prévia is not an iframe')
  return frame
}

function sent(from: Window | null, origin: string, data: unknown = ENTRY) {
  fireEvent(window, new MessageEvent('message', { origin, source: from, data }))
}

test('vazio: antes do primeiro app, a Prévia diz que não há prévia', async () => {
  openProject()
  expect(await screen.findByText(NO_PREVIEW)).toBeTruthy()
  expect(screen.queryByTitle('Prévia')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Recarregar' })).toBeNull()
})

test('janela: o app num iframe do endereço da Prévia, com Recarregar, esse endereço e Computador e Celular só de ícone', async () => {
  openProject({ appVersion: 1 })
  const frame = await screen.findByTitle('Prévia')
  expect(frame.getAttribute('src')).toBe(`${PREVIEW}/`)
  const sandbox = frame.getAttribute('sandbox') ?? ''
  expect(sandbox).toContain('allow-scripts')
  expect(sandbox).not.toContain('allow-top-navigation')
  const computer = screen.getByRole('button', { name: 'Computador' })
  expect(computer.getAttribute('aria-pressed')).toBe('true')
  expect(frame.className).not.toContain('w-phone')
  const bar = screen.getByRole('region', { name: 'Prévia' })
  expect(within(bar).getByText(PEDIDOS_PREVIEW_ADDRESS).className).toContain('font-mono')
  expect(within(bar).queryByText(PEDIDOS_ADDRESS)).toBeNull()
  expect(within(bar).getByText('versão 1')).toBeTruthy()
  expect(computer.textContent).toBe('')
  fireEvent.click(screen.getByRole('button', { name: 'Celular' }))
  await waitFor(() => expect(iframe().className).toContain('w-phone'))
  expect(screen.getByRole('button', { name: 'Celular' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getAllByRole('button', { name: 'Recarregar' })).toHaveLength(1)
  expect(screen.queryByText(NO_PREVIEW)).toBeNull()
})

test('Recarregar: o iframe recarrega e o Projeto não é lido de novo', async () => {
  const { reads } = openProject({ appVersion: 1 })
  const before = await screen.findByTitle('Prévia')
  const readsBefore = reads.project
  fireEvent.click(screen.getByRole('button', { name: 'Recarregar' }))
  await waitFor(() => expect(iframe()).not.toBe(before))
  expect(reads.project).toBe(readsBefore)
})

test('Celular: a visão fica no endereço e volta com Computador', async () => {
  const { conexus } = openProject({ appVersion: 1 })
  await screen.findByTitle('Prévia')
  fireEvent.click(screen.getByRole('button', { name: 'Celular' }))
  await waitFor(() => expect(conexus.router.state.location.search).toMatchObject({ view: 'phone' }))
  // The Projeto's guard reads its name on each visit, so the page follows the address a beat later.
  // Until it does, Computador is still the chosen item, and tapping it changes nothing.
  await waitFor(() => expect(iframe().className).toContain('w-phone'))
  fireEvent.click(screen.getByRole('button', { name: 'Computador' }))
  await waitFor(() =>
    expect(conexus.router.state.location.search).toMatchObject({ view: 'computer' }),
  )
  await waitFor(() => expect(iframe().className).not.toContain('w-phone'))
})

test('celular de verdade: Recarregar, o endereço da Prévia e Abrir app ao publicado na barra; sem Computador e Celular', async () => {
  onAPhone()
  openProject({ appVersion: 1, publishedVersion: 1 })
  const bar = await screen.findByRole('region', { name: 'Prévia' })
  expect(within(bar).getByRole('button', { name: 'Recarregar' })).toBeTruthy()
  expect(within(bar).getByText(PEDIDOS_PREVIEW_ADDRESS)).toBeTruthy()
  expect(within(bar).getByRole('link', { name: 'Abrir app' }).getAttribute('href')).toBe(`${APP}/`)
  expect(screen.queryByRole('button', { name: 'Computador' })).toBeNull()
  expect(screen.getAllByRole('link', { name: 'Abrir app' })).toHaveLength(1)
})

test('celular de verdade: antes do primeiro Publicar, a barra não oferece Abrir app', async () => {
  onAPhone()
  openProject({ appVersion: 1 })
  const bar = await screen.findByRole('region', { name: 'Prévia' })
  expect(within(bar).getByRole('button', { name: 'Recarregar' })).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Abrir app' })).toBeNull()
})

test('Celular: tocar no item já escolhido não troca a visão', async () => {
  const { conexus } = openProject({ appVersion: 1 })
  await screen.findByTitle('Prévia')
  fireEvent.click(screen.getByRole('button', { name: 'Celular' }))
  await waitFor(() => expect(conexus.router.state.location.search).toMatchObject({ view: 'phone' }))
  // Celular is the chosen item only once the page follows the address.
  await waitFor(() => expect(iframe().className).toContain('w-phone'))
  fireEvent.click(screen.getByRole('button', { name: 'Celular' }))
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(conexus.router.state.location.search).toMatchObject({ view: 'phone' })
  expect(iframe().className).toContain('w-phone')
})

test('recarga: a versão nova do app recarrega o iframe', async () => {
  const { view, conexus } = openProject({ appVersion: 1 })
  const before = await screen.findByTitle('Prévia')
  view.appVersion = 2
  await previewChanged(conexus.queryClient, {
    companyId: CompanyId.parse(COMPANY.id),
    projectId: PEDIDOS.id,
  })
  await waitFor(() => expect(iframe()).not.toBe(before))
})

test('entrada: a mensagem do iframe leva à passagem, e o iframe vai ao location', async () => {
  openProject({ appVersion: 1 })
  const bodies = handoffs()
  await screen.findByTitle('Prévia')
  sent(iframe().contentWindow, PREVIEW)
  await waitFor(() => expect(iframe().getAttribute('src')).toBe(LOCATION))
  expect(bodies).toEqual([{ host: ENTRY.host, binding: ENTRY.binding }])
})

test('entrada: uma mensagem de outra origem, de outra janela ou que não é a entrada é ignorada', async () => {
  openProject({ appVersion: 1 })
  const bodies = handoffs()
  await screen.findByTitle('Prévia')
  sent(iframe().contentWindow, 'https://outro.example.test')
  sent(iframe().contentWindow, APP)
  sent(window, PREVIEW)
  sent(iframe().contentWindow, PREVIEW, { type: 'outra', host: ENTRY.host })
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(bodies).toEqual([])
  expect(iframe().getAttribute('src')).toBe(`${PREVIEW}/`)
})

test('aviso: no WebKit da Apple, dentro da janela e acima do iframe; o Abrir app é o do alto', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 26_6 like Mac OS X) AppleWebKit/605.1.15 Version/26.6 Mobile/15E148 Safari/604.1',
  )
  openProject({ appVersion: 1, publishedVersion: 1 })
  const notice = (await screen.findByText(WEBKIT)).closest('[role="status"]')
  if (!(notice instanceof HTMLElement)) throw new Error('the notice has no status region')
  expect(within(notice).queryByRole('link', { name: 'Abrir app' })).toBeNull()
  expect(screen.getByRole('region', { name: 'Prévia' }).contains(notice)).toBe(true)
  const link = screen.getByRole('link', { name: 'Abrir app' })
  expect(link.getAttribute('href')).toBe(`${APP}/`)
  expect(link.getAttribute('target')).toBe('_blank')
  expect(link.getAttribute('rel')).toBe('noopener noreferrer')
  expect(notice.compareDocumentPosition(iframe()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(iframe().getAttribute('src')).toBe(`${PREVIEW}/`)
})

test('aviso: antes do primeiro Publicar, sem Abrir app em lugar nenhum', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(APPLE)
  openProject({ appVersion: 1 })
  const notice = (await screen.findByText(WEBKIT)).closest('[role="status"]')
  if (!(notice instanceof HTMLElement)) throw new Error('the notice has no status region')
  expect(within(notice).queryByRole('link', { name: 'Abrir app' })).toBeNull()
})

test('aviso: Fechar aviso o esconde, e a aba lembra', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(APPLE)
  openProject({ appVersion: 1 })
  await screen.findByText(WEBKIT)
  fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }))
  expect(screen.queryByText(WEBKIT)).toBeNull()
  cleanup()
  openProject({ appVersion: 1 })
  await screen.findByTitle('Prévia')
  expect(screen.queryByText(WEBKIT)).toBeNull()
})

test('entrada recusada: a frase da falha no lugar do iframe, e Recarregar tenta de novo', async () => {
  openProject({ appVersion: 1 })
  server.use(http.post('*/api/apps/frame-handoff', () => refusal('DATABASE_UNAVAILABLE')))
  await screen.findByTitle('Prévia')
  sent(iframe().contentWindow, PREVIEW)
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toBe(sentenceOfCode('DATABASE_UNAVAILABLE'))
  expect(screen.queryByTitle('Prévia')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Recarregar' }))
  expect((await screen.findByTitle('Prévia')).getAttribute('src')).toBe(`${PREVIEW}/`)
})

test('entrada recusada por dado que a pessoa não alcança: as duas frases no lugar do iframe', async () => {
  server.use(http.post('*/api/apps/frame-handoff', () => refusal('APP_DATA_NOT_REACHED')))
  openProject({ appVersion: 1 })
  await screen.findByTitle('Prévia')
  sent(iframe().contentWindow, PREVIEW)
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toBe(
    'Você não tem acesso a todos os dados que este app usa. Peça ao administrador acesso às tabelas que o app lê.',
  )
})

test('sem o endereço da Prévia, o palco, mesmo com o endereço do app e uma versão', async () => {
  const project = {
    ...{ ...PEDIDOS, appVersion: 1, publishedVersion: 1 },
    ...{ mayDelete: true, mayPublish: true },
    ...{ addressName: 'pedidos', address: PEDIDOS_ADDRESS, previewAddress: null },
  }
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/projects/${PEDIDOS.id}`, () =>
      HttpResponse.json(getProject.success.body.parse({ project })),
    ),
    ...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: true }),
  )
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [PROJECT] }))} />)
  expect(await screen.findByText(NO_PREVIEW)).toBeTruthy()
  expect(screen.queryByTitle('Prévia')).toBeNull()
})

test('aviso: fora do WebKit da Apple, nada', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36',
  )
  openProject({ appVersion: 1 })
  await screen.findByTitle('Prévia')
  expect(screen.queryByText(WEBKIT)).toBeNull()
})
