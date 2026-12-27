import type { NotificationRow } from '@conexus/contracts'
import { listNotifications, NotificationId } from '@conexus/contracts'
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
import { Conexus, createConexus } from '../../../main.tsx'
import { COMPANY } from '../../../platform/fixtures.ts'
import { i18n } from '../../../platform/i18n.ts'
import { hubServer, PEDIDOS, projectsRead, refusal } from '../../../platform/test-hub.tsx'

// O sino: o número de não lidas e o painel (step 24.2, criterion 21).
const server = hubServer()
const FRAME = `/${COMPANY.nickname}/projects`
const ROW = listNotifications.success.body.shape.notifications.element

const MODEL_ID = '00000000-0000-4000-8000-0000000000aa'
const NOTAS = {
  layer: 'silver',
  name: 'sankhya__notas',
  label: { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' },
}
const VENDA = { layer: 'gold', name: 'venda', id: MODEL_ID }

/** A treatment notice, as the Hub sends it. */
function treatment(n: number, kind: string, table: object | null, fields: object = {}) {
  return ROW.parse({
    kind,
    id: NotificationId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, '0')}`),
    createdAt: '2026-11-01T10:00:00.000Z',
    read: false,
    table,
    ...fields,
  })
}

/** A held table's notice, for the tests that only count and mark. */
function notification(n: number, fields: object = {}): NotificationRow {
  return treatment(n, 'TREATMENT_HELD', NOTAS, fields)
}

/** A connection's notice, as the Hub sends it. */
function refused(n: number): NotificationRow {
  const { table: _, ...row } = Object(notification(n))
  return ROW.parse({
    ...row,
    kind: 'CONNECTION_REFUSED',
    connection: { slug: 'sankhya', name: 'Sankhya' },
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
  const trigger = await screen.findByRole('button', { name: 'Avisos' })
  fireEvent.click(trigger)
  expect(await screen.findByText('Nenhuma notificação.')).toBeTruthy()
})

for (const [language, name] of [
  ['en', 'Invoices and orders'],
  ['pt-BR', 'Notas e pedidos'],
] as const) {
  test(`o aviso nomeia a tabela tratada na língua da tela: ${language}`, async () => {
    await i18n.changeLanguage(language)
    await bell([treatment(1, 'TREATMENT_HELD', NOTAS)])
    const unread = i18n.t('notifications:unread', { count: 1 })
    const trigger = i18n.t('notifications:noticesWithCount', { unread })
    fireEvent.click(await screen.findByRole('button', { name: trigger }))
    expect(await screen.findByText(i18n.t('notifications:held', { name }))).toBeTruthy()
    await i18n.changeLanguage('pt-BR')
  })
}

test('Marcar todas como lidas zera o número', async () => {
  const { sent } = await bell([notification(1), notification(2)])
  fireEvent.click(await screen.findByRole('button', { name: 'Avisos: 2 não lidas' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Marcar todas como lidas' }))
  expect(await screen.findByRole('button', { name: 'Avisos' })).toBeTruthy()
  expect(sent).toEqual([{ body: { all: true } }])
})

test('a leitura que falha mostra a frase do código e Tentar de novo no painel', async () => {
  await bell([], { failRead: true })
  fireEvent.click(await screen.findByRole('button', { name: 'Avisos' }))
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
    expect(await screen.findByRole('button', { name: 'Avisos: 1 não lida' })).toBeTruthy()
    const before = reads()
    await vi.advanceTimersByTimeAsync(60_000)
    await vi.waitFor(() => expect(reads()).toBeGreaterThan(before))
    const afterTick = reads()
    fireEvent.click(screen.getByRole('button', { name: 'Avisos: 1 não lida' }))
    await vi.waitFor(() => expect(reads()).toBeGreaterThan(afterTick))
  } finally {
    vi.useRealTimers()
  }
})

test('o número de não lidas aparece no sino, à vista, e some quando tudo foi lido', async () => {
  await bell([notification(1), notification(2), notification(3, { read: true })])
  const trigger = await screen.findByRole('button', { name: 'Avisos: 2 não lidas' })
  expect(within(trigger).getByText('2')).toBeTruthy()
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('button', { name: 'Marcar todas como lidas' }))
  const quiet = await screen.findByRole('button', { name: 'Avisos' })
  expect(within(quiet).queryByText('2')).toBeNull()
})

test('sem não lidas o painel não oferece Marcar todas como lidas', async () => {
  await bell([notification(1, { read: true })])
  fireEvent.click(await screen.findByRole('button', { name: 'Avisos' }))
  const panel = await screen.findByRole('dialog')
  expect(await within(panel).findByRole('link')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Marcar todas como lidas' })).toBeNull()
})

test('o sino fica no pé do trilho, antes de Ajustes e da conta, no computador e na gaveta do celular', async () => {
  await bell([notification(1)])
  const desktop = await screen.findByRole('button', { name: 'Avisos: 1 não lida' })
  const rail = desktop.closest('[data-slot="sidebar-rail-column"]')
  expect(rail).not.toBeNull()
  const foot = [...(rail?.querySelectorAll('a, button') ?? [])].map(
    (one) => one.getAttribute('aria-label') ?? one.textContent,
  )
  expect(foot.slice(-4)).toEqual([
    'Buscar',
    'Avisos: 1 não lida',
    'Ajustes',
    expect.stringMatching(/^Conta de /),
  ])
  expect(desktop.closest('header')).toBeNull()
  cleanup()
  await onPhone(async () => {
    await bell([notification(1)])
    fireEvent.click(
      await screen.findByRole('button', { name: 'Abrir navegação, 1 notificação não lida' }),
    )
    const phone = await screen.findByRole('button', { name: 'Avisos: 1 não lida' })
    expect(screen.getAllByRole('button', { name: /^Avisos/ })).toHaveLength(1)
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

async function openedPanel(rows: NotificationRow[], name: string) {
  const opened = await bell(rows)
  fireEvent.click(await screen.findByRole('button', { name }))
  return { ...opened, panel: await screen.findByRole('dialog') }
}

test('o painel lista "<tabela> travou" e "<tabela> voltou", mais novo primeiro, com o link para a tabela', async () => {
  const { panel } = await openedPanel(
    [treatment(1, 'TREATMENT_BACK', VENDA), treatment(3, 'TREATMENT_HELD', NOTAS, { read: true })],
    'Avisos: 1 não lida',
  )
  const links = await within(panel).findAllByRole('link')
  expect(links.map((link) => link.textContent?.replace(/\d.*$/, ''))).toEqual([
    'Não lida: venda voltou',
    'Notas e pedidos travou',
  ])
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    `/${COMPANY.nickname}/data/gold/venda`,
    `/${COMPANY.nickname}/data/silver/sankhya__notas`,
  ])
})

test('o aviso de uma tabela que saiu diz "Esta tabela não existe mais" e abre a página da empresa; tocar marca como lida e fecha', async () => {
  const gone = treatment(1, 'TREATMENT_HELD', null)
  const { panel, conexus, sent } = await openedPanel([gone], 'Avisos: 1 não lida')
  const link = await within(panel).findByRole('link', { name: /Esta tabela não existe mais/ })
  expect(link.getAttribute('href')).toBe(`/${COMPANY.nickname}`)
  fireEvent.click(link)
  await waitFor(() => expect(conexus.router.state.location.pathname).toBe(`/${COMPANY.nickname}`))
  await waitFor(() => expect(sent).toEqual([{ body: { ids: [gone.id] } }]))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(conexus.router.state.status).toBe('idle'))
})

test('o aviso de uma ligação que caiu diz qual e abre a ligação', async () => {
  await bell([refused(1)])
  fireEvent.click(await screen.findByRole('button', { name: 'Avisos: 1 não lida' }))
  const link = await screen.findByRole('link', {
    name: /A ligação Sankhya caiu: o login foi recusado/,
  })
  expect(link.getAttribute('href')).toBe(`/${COMPANY.nickname}/data/sources/sankhya`)
})
