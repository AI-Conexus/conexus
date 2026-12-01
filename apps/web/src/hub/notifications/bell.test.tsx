import type { NotificationRow } from '@conexus/hub-api'
import { listNotifications, NotificationId } from '@conexus/hub-api'
import { createMemoryHistory } from '@tanstack/react-router'
import {
  cleanup,
  fireEvent,
  getConfig,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test, vi } from 'vitest'
import { Conexus, createConexus } from '../../main.tsx'
import { COMPANY } from '../../platform/fixtures.ts'
import { hubServer, PEDIDOS, projectsRead, refusal } from '../../platform/test-hub.tsx'

// O sino: o número de não lidas, o painel e o que tocar faz (step 24.2, criterion 21).
const server = hubServer()
const FRAME = `/companies/${COMPANY.id}/projects`
const ROW = listNotifications.success.body.shape.notifications.element
const OPENED = /Bruno pede para publicar a versão 5 de Encomendas\./

function notification(n: number, fields: Record<string, unknown> = {}): NotificationRow {
  return ROW.parse({
    kind: 'REQUEST_OPENED',
    id: NotificationId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, '0')}`),
    createdAt: '2026-11-01T10:00:00.000Z',
    read: false,
    projectId: PEDIDOS.id,
    projectName: 'Encomendas',
    number: 5,
    requestedBy: { name: 'Bruno' },
    ...fields,
  })
}

type Sent = { body: unknown }

/** The Hub's notifications: a list that changes as they are marked, and every marking; the page loaded. */
async function bell(rows: NotificationRow[], options: { failRead?: boolean } = {}) {
  const sent: Sent[] = []
  let reads = 0
  server.use(
    ...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: false }),
    http.get('*/api/companies/:companyId/notifications', () => {
      reads += 1
      if (options.failRead) return refusal('DATABASE_UNAVAILABLE')
      return HttpResponse.json({
        notifications: rows,
        unread: rows.filter((one) => !one.read).length,
        next: { kind: 'END' },
      })
    }),
    http.post('*/api/companies/:companyId/notifications/read', async ({ request }) => {
      const body: unknown = await request.json()
      sent.push({ body })
      const ids = Object(body).all === true ? undefined : new Set<string>(Object(body).ids)
      for (const [at, one] of rows.entries()) {
        if (ids === undefined || ids.has(one.id)) rows[at] = { ...one, read: true }
      }
      return new HttpResponse(null, { status: 204 })
    }),
  )
  const conexus = createConexus(createMemoryHistory({ initialEntries: [FRAME] }))
  render(<Conexus conexus={conexus} />)
  await vi.waitFor(() => expect(conexus.router.state.status).toBe('idle'), {
    timeout: getConfig().asyncUtilTimeout,
  })
  return { conexus, sent, reads: () => reads }
}

test('sem aviso, o sino não tem número e o painel diz que não há notificação', async () => {
  await bell([])
  const trigger = await screen.findByRole('button', { name: 'Notificações' })
  fireEvent.click(trigger)
  expect(await screen.findByText('Nenhuma notificação.')).toBeTruthy()
})

test('o sino mostra o número de não lidas; o painel lista, e tocar numa abre a área do Projeto e a marca lida', async () => {
  const rows = [notification(1), notification(2), notification(3, { read: true })]
  const { conexus, sent } = await bell(rows)
  fireEvent.click(await screen.findByRole('button', { name: 'Notificações: 2 não lidas' }))
  const panel = await screen.findByRole('dialog')
  expect(within(panel).getAllByText(OPENED)).toHaveLength(3)
  const [first] = within(panel).getAllByRole('link', { name: OPENED })
  if (first === undefined) throw new Error('the unread notification has no link')
  fireEvent.click(first)
  await waitFor(() =>
    expect(conexus.router.state.location.pathname).toBe(
      `/companies/${COMPANY.id}/projects/${PEDIDOS.id}`,
    ),
  )
  await waitFor(() => expect(sent).toEqual([{ body: { ids: [rows[0]?.id] } }]))
  expect(await screen.findByRole('button', { name: 'Notificações: 1 não lida' })).toBeTruthy()
  await waitFor(() => expect(conexus.router.state.status).toBe('idle'))
})

test('Marcar todas como lidas zera o número', async () => {
  const { sent } = await bell([notification(1), notification(2)])
  fireEvent.click(await screen.findByRole('button', { name: 'Notificações: 2 não lidas' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Marcar todas como lidas' }))
  expect(await screen.findByRole('button', { name: 'Notificações' })).toBeTruthy()
  expect(sent).toEqual([{ body: { all: true } }])
})

function request(n: number, fields: Record<string, unknown>): NotificationRow {
  return ROW.parse({
    id: NotificationId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, '0')}`),
    createdAt: '2026-11-01T10:00:00.000Z',
    read: false,
    projectId: PEDIDOS.id,
    projectName: 'Encomendas',
    number: 5,
    ...fields,
  })
}

test('pedidos: as frases de quem decide e de quem pediu, e o toque abre a área do Projeto', async () => {
  const decided = { kind: 'REQUEST_DECIDED', reason: null, decidedBy: { name: 'Ana' } }
  const { conexus } = await bell([
    request(1, { kind: 'REQUEST_OPENED', requestedBy: { name: 'Bruno' } }),
    request(2, { ...decided, outcome: 'APPROVED' }),
    request(3, { ...decided, number: 6, outcome: 'DECLINED', reason: 'falta o logo' }),
    request(4, { ...decided, number: 6, outcome: 'DECLINED' }),
    request(5, { ...decided, number: 6, outcome: 'SUPERSEDED', decidedBy: { name: 'Diego' } }),
    request(6, { ...decided, outcome: 'APPROVED', decidedBy: null }),
    request(7, { ...decided, number: 6, outcome: 'DECLINED', decidedBy: null }),
  ])
  fireEvent.click(await screen.findByRole('button', { name: 'Notificações: 7 não lidas' }))
  const panel = await screen.findByRole('dialog')
  for (const sentence of [
    'Bruno pede para publicar a versão 5 de Encomendas.',
    'Ana publicou a versão 5 que você pediu.',
    'Ana recusou publicar a versão 6: falta o logo.',
    'Ana recusou publicar a versão 6.',
    'Outra versão de Encomendas foi publicada; o seu pedido da versão 6 fechou.',
    'A versão 5 que você pediu foi publicada.',
    'O pedido da versão 6 foi recusado.',
  ])
    expect(within(panel).getByText(sentence)).toBeTruthy()
  const lines = within(panel).getAllByRole('link')
  expect(lines).toHaveLength(7)
  const area = `/companies/${COMPANY.id}/projects/${PEDIDOS.id}`
  expect(new Set(lines.map((one) => one.getAttribute('href')))).toEqual(new Set([area]))
  const [opened] = lines
  if (opened === undefined) throw new Error('the request has no line')
  fireEvent.click(opened)
  await waitFor(() => expect(conexus.router.state.location.pathname).toBe(area))
  await waitFor(() => expect(conexus.router.state.status).toBe('idle'))
})

test('a leitura que falha mostra a frase do código e Tentar de novo no painel', async () => {
  await bell([], { failRead: true })
  fireEvent.click(await screen.findByRole('button', { name: 'Notificações' }))
  expect(await screen.findByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
})

async function onPhone(run: () => Promise<void>) {
  const phone = vi.spyOn(globalThis, 'matchMedia').mockImplementation((media: string) =>
    Object.assign(new EventTarget(), {
      matches: media.includes('767'),
      media,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => true,
    }),
  )
  try {
    await run()
  } finally {
    phone.mockRestore()
  }
}

test('o número é lido de novo a cada 60 segundos com a janela visível, e abrir o painel lê outra vez', async () => {
  // Testing Library's `waitFor` polls with `setInterval`, so this test waits with `setTimeout` instead.
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    const { reads } = await bell([notification(1)])
    expect(await screen.findByRole('button', { name: 'Notificações: 1 não lida' })).toBeTruthy()
    const before = reads()
    await vi.advanceTimersByTimeAsync(60_000)
    await vi.waitFor(() => expect(reads()).toBeGreaterThan(before))
    const afterTick = reads()
    fireEvent.click(screen.getByRole('button', { name: 'Notificações: 1 não lida' }))
    await vi.waitFor(() => expect(reads()).toBeGreaterThan(afterTick))
  } finally {
    vi.useRealTimers()
  }
})

test('o número de não lidas aparece no sino, à vista, e some quando tudo foi lido', async () => {
  await bell([notification(1), notification(2), notification(3, { read: true })])
  const trigger = await screen.findByRole('button', { name: 'Notificações: 2 não lidas' })
  expect(within(trigger).getByText('2')).toBeTruthy()
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('button', { name: 'Marcar todas como lidas' }))
  const quiet = await screen.findByRole('button', { name: 'Notificações' })
  expect(within(quiet).queryByText('2')).toBeNull()
})

test('sem não lidas o painel não oferece Marcar todas como lidas', async () => {
  await bell([notification(1, { read: true })])
  fireEvent.click(await screen.findByRole('button', { name: 'Notificações' }))
  expect(await screen.findByRole('link', { name: OPENED })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Marcar todas como lidas' })).toBeNull()
})

test('o sino fica no pé do trilho, acima da conta, no computador e na gaveta do celular', async () => {
  await bell([notification(1)])
  const desktop = await screen.findByRole('button', { name: 'Notificações: 1 não lida' })
  const rail = desktop.closest('[data-slot="sidebar-rail-column"]')
  expect(rail).not.toBeNull()
  const foot = [...(rail?.querySelectorAll('a, button') ?? [])].map((one) =>
    one.getAttribute('aria-label'),
  )
  expect(foot.slice(-3)).toEqual([
    'Configurações',
    'Notificações: 1 não lida',
    expect.stringMatching(/^Conta de /),
  ])
  expect(desktop.closest('header')).toBeNull()
  cleanup()
  await onPhone(async () => {
    await bell([notification(1)])
    fireEvent.click(
      await screen.findByRole('button', { name: 'Abrir navegação, 1 notificação não lida' }),
    )
    const phone = await screen.findByRole('button', { name: 'Notificações: 1 não lida' })
    expect(screen.getAllByRole('button', { name: /^Notificações/ })).toHaveLength(1)
    expect(phone.closest('[data-mobile="true"]')).not.toBeNull()
  })
})

test('com a janela escondida o número não é lido de novo', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const visibility = vi.spyOn(document, 'visibilityState', 'get')
  try {
    visibility.mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    const { reads, conexus } = await bell([notification(1)])
    await vi.waitFor(() => expect(reads()).toBeGreaterThan(0))
    await vi.waitFor(() => expect(conexus.queryClient.isFetching()).toBe(0))
    const before = reads()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(conexus.queryClient.isFetching()).toBe(0)
    expect(reads()).toBe(before)
  } finally {
    visibility.mockRestore()
    vi.useRealTimers()
  }
})
