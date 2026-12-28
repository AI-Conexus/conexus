import { CompanyRecord } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { delay, HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import {
  awaitingCompany,
  centralHub,
  DELETING_COMPANY,
  hubServer,
  pageMain,
  refusal,
} from '../../../lib/test-hub.tsx'
import { Conexus, createConexus } from '../../../main.tsx'

const server = hubServer()
const COMPANY = awaitingCompany()
const UNCONFIRMED = 'Não confirmamos a exclusão. Veja a lista antes de tentar de novo.'

/** The Central with one company, the delete answered by `answer`; `companies` empties on a 204. */
function hub(answer: () => Response) {
  const companies = [COMPANY]
  const sent: unknown[] = []
  const reads = { company: 0 }
  server.use(
    http.delete('*/api/clients/:companyId', async ({ request }) => {
      sent.push(await request.json())
      const response = answer()
      if (response.status === 204) companies.pop()
      return response
    }),
    http.get('*/api/clients/:companyId', () => {
      reads.company += 1
      const [company] = companies
      return company ? HttpResponse.json({ client: company }) : refusal('NOT_FOUND')
    }),
    ...centralHub(companies),
  )
  return { sent, reads }
}

async function open() {
  const conexus = createConexus(
    createMemoryHistory({ initialEntries: [`/operations/clients/${COMPANY.companyId}`] }),
  )
  render(<Conexus conexus={conexus} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Apagar cliente' }))
  return { dialog: await screen.findByRole('alertdialog'), router: conexus.router }
}

function confirm(name = COMPANY.name) {
  fireEvent.change(screen.getByLabelText('Digite o nome do cliente'), { target: { value: name } })
  fireEvent.click(screen.getByRole('button', { name: 'Apagar cliente' }))
}

test('vazio: o título, o que sai, o campo com o foco, Cancelar e Apagar cliente desabilitado', async () => {
  hub(() => new HttpResponse(null, { status: 204 }))
  const { dialog } = await open()
  expect(screen.getByRole('heading', { name: 'Apagar Empresa Teste?' })).toBeTruthy()
  expect(dialog.textContent).toContain(
    'Saem a empresa, os membros, os convites e o cadastro. Os Projetos, o banco e o lake da empresa também serão apagados. As pessoas continuam com as contas delas.',
  )
  const field = screen.getByLabelText('Digite o nome do cliente')
  await waitFor(() => expect(document.activeElement).toBe(field))
  expect(screen.getByRole('button', { name: 'Apagar cliente' })).toHaveProperty('disabled', true)
  // Modal: the page behind is hidden from assistive technology while the dialog is open.
  expect(screen.queryByRole('button', { name: 'Corrigir dados' })).toBeNull()
  expect(screen.getAllByRole('button', { name: 'Apagar cliente' })).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(screen.getByRole('button', { name: 'Corrigir dados' })).toBeTruthy()
})

test('Enter sem o nome não confirma; um nome diferente também não', async () => {
  const { sent } = hub(() => new HttpResponse(null, { status: 204 }))
  await open()
  const field = screen.getByLabelText('Digite o nome do cliente')
  fireEvent.change(field, { target: { value: 'empresa teste' } })
  fireEvent.submit(field.closest('form') ?? field)
  await screen.findByText('O nome não confere.')
  expect(screen.getByRole('button', { name: 'Apagar cliente' })).toHaveProperty('disabled', true)
  expect(sent).toEqual([])
})

test('204: envia o nome e a revisão lida, vai à lista com "Cliente apagado." e o cliente some', async () => {
  const { sent } = hub(() => new HttpResponse(null, { status: 204 }))
  const { router } = await open()
  confirm()
  expect(await screen.findByText('Cliente apagado.')).toBeTruthy()
  expect(within(screen.getByRole('main')).getByText('Nenhum cliente cadastrado.')).toBeTruthy()
  await waitFor(() => expect(router.state.status).toBe('idle'))
  expect(sent).toEqual([{ name: 'Empresa Teste', revision: 0 }])
})

test('enquanto apaga, "Apagando…" e os botões bloqueados', async () => {
  const answer = Promise.withResolvers<void>()
  hub(() => new HttpResponse(null, { status: 204 }))
  server.use(
    http.delete('*/api/clients/:companyId', async () => {
      await answer.promise
      return refusal('CLIENT_STALE')
    }),
  )
  await open()
  confirm()
  expect(await screen.findByRole('button', { name: 'Apagando…' })).toHaveProperty('disabled', true)
  expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveProperty('disabled', true)
  answer.resolve()
  await screen.findByRole('alert')
})

for (const [name, answer] of [
  ['corte', () => HttpResponse.error()],
  ['502 da borda', () => new HttpResponse('<html></html>', { status: 502 })],
  ['503 do banco', () => refusal('DATABASE_UNAVAILABLE')],
] as const) {
  test(`${name}: o diálogo fica e diz que não confirmou`, async () => {
    hub(answer)
    await open()
    confirm()
    expect((await screen.findByRole('alert')).textContent).toBe(UNCONFIRMED)
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    expect(screen.getByLabelText('Digite o nome do cliente')).toHaveProperty('value', COMPANY.name)
  })
}

test('404: fecha e vai à lista com "Este cliente não existe mais."', async () => {
  hub(() => refusal('NOT_FOUND'))
  const { router } = await open()
  confirm()
  expect(await screen.findByText('Este cliente não existe mais.')).toBeTruthy()
  expect(screen.queryByRole('alertdialog')).toBeNull()
  await waitFor(() => expect(router.state.status).toBe('idle'))
})

test('412: "Este cliente mudou." e o cliente é lido de novo, com a revisão nova', async () => {
  const { reads, sent } = hub(() => refusal('CLIENT_STALE'))
  await open()
  const before = reads.company
  server.use(
    http.get('*/api/clients/:companyId', () => {
      reads.company += 1
      return HttpResponse.json({ client: CompanyRecord.parse({ ...COMPANY, revision: 1 }) })
    }),
  )
  confirm()
  expect((await screen.findByRole('alert')).textContent).toBe('Este cliente mudou.')
  await waitFor(() => expect(reads.company).toBeGreaterThan(before))
  confirm()
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[1]).toEqual({ name: 'Empresa Teste', revision: 1 })
})

test('422: "O nome não confere." no campo', async () => {
  hub(() => refusal('CLIENT_NAME_MISMATCH'))
  await open()
  confirm()
  expect(await screen.findByText('O nome não confere.')).toBeTruthy()
  await waitFor(() =>
    expect(screen.getByLabelText('Digite o nome do cliente').getAttribute('aria-invalid')).toBe(
      'true',
    ),
  )
})

test('503 exclusão em andamento: a página do cliente e a lista da Central leem de novo', async () => {
  const companies = [COMPANY]
  server.use(
    http.delete('*/api/clients/:companyId', () => {
      companies[0] = DELETING_COMPANY
      return refusal('CLIENT_DELETION_PENDING')
    }),
    ...centralHub(companies),
  )
  const conexus = createConexus(createMemoryHistory({ initialEntries: ['/operations/clients'] }))
  render(<Conexus conexus={conexus} />)
  fireEvent.click(await within(await pageMain()).findByRole('link', { name: /Empresa Teste/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Apagar cliente' }))
  confirm()
  expect(await screen.findByText('Exclusão em andamento.')).toBeTruthy()
  await conexus.router.navigate({ to: '/operations/clients' })
  expect(await within(await pageMain()).findByText('Exclusão em andamento')).toBeTruthy()
})

test("apagado: a lista da Central não mostra o cliente ao lado de 'Cliente apagado.' (web W12)", async () => {
  const companies = [COMPANY]
  let deleted = false
  server.use(
    http.delete('*/api/clients/:companyId', () => {
      deleted = true
      companies.pop()
      return new HttpResponse(null, { status: 204 })
    }),
    // Only the read after the delete is held, so the list on screen is not the fresh one yet.
    http.get('*/api/clients', async () => {
      if (deleted) await delay(300)
      return undefined
    }),
    ...centralHub(companies),
  )
  const conexus = createConexus(createMemoryHistory({ initialEntries: ['/operations/clients'] }))
  render(<Conexus conexus={conexus} />)
  fireEvent.click(await within(await pageMain()).findByRole('link', { name: /Empresa Teste/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Apagar cliente' }))
  confirm()
  await screen.findByText('Cliente apagado.')
  expect(screen.queryByRole('link', { name: /Empresa Teste/ })).toBeNull()
  await waitFor(() => expect(conexus.router.state.status).toBe('idle'))
})
