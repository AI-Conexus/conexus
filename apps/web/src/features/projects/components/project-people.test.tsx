import { FAILURES, listProjectPeople } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { delay, HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, PEDIDOS, projectsRead, refusal } from '../../../platform/test-hub.tsx'
import { pickOption } from '../../../platform/test-hub-access.tsx'

const server = hubServer()
const PEOPLE = `/api/companies/${COMPANY.id}/projects/${PEDIDOS.id}/people`
const ADDRESS = `/${COMPANY.nickname}/projects/${PEDIDOS.addressName}/people`

const DORA = { personId: 'person-dora', name: 'Dora Neves', email: 'dora@example.test' }
const BIA = { personId: 'person-bia', name: 'Bia Lopes', email: 'bia@example.test' }
const CAIO = { personId: 'person-caio', name: 'Caio Mota', email: 'caio@example.test' }

const A = 'Só quem criou o Projeto, o dono ou um administrador pode compartilhar e tirar pessoas.'
const B = 'Só o dono ou um administrador pode compartilhar e tirar pessoas.'

function view(fields: { people?: unknown[]; mayShare?: boolean; mayShareWith?: unknown[] } = {}) {
  return listProjectPeople.success.body.parse({
    people: [
      { ...DORA, creator: true, mayRemove: false },
      { ...BIA, creator: false, mayRemove: true },
    ],
    mayShare: true,
    mayShareWith: [CAIO],
    ...fields,
  })
}

/** The Hub with Pedidos' people in `state.read`; every write is recorded and answered by `share`. */
function hub(state: { read: ReturnType<typeof view> }, share?: () => Response) {
  const writes: [string, string][] = []
  server.use(
    ...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: true }),
    http.get(`*${PEOPLE}`, () => HttpResponse.json(state.read)),
    http.put(`*${PEOPLE}/:personId`, ({ params }) => {
      writes.push(['PUT', String(params.personId)])
      return share?.() ?? new HttpResponse(null, { status: 204 })
    }),
    http.delete(`*${PEOPLE}/:personId`, ({ params }) => {
      writes.push(['DELETE', String(params.personId)])
      state.read = view({ people: [{ ...DORA, creator: true, mayRemove: false }] })
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return writes
}

async function open() {
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [ADDRESS] }))} />)
  await screen.findByRole('heading', { name: 'Pessoas no Projeto' })
}

async function table() {
  return within(await screen.findByRole('table', { name: 'Pessoas no Projeto' }))
}

test('quem pode compartilhar: lista quem está, marca quem criou, e "Tirar" não aparece em quem criou', async () => {
  hub({ read: view() })
  await open()
  const rows = (await table()).getAllByRole('row').slice(1)
  expect(rows.map((row) => row.textContent)).toEqual([
    'Dora Nevesdora@example.testcriou o Projeto',
    'Bia Lopesbia@example.testTirar',
  ])
  expect(screen.getByRole('button', { name: 'Compartilhar' })).toBeTruthy()
  expect(screen.queryByText(A)).toBeNull()
  expect(screen.queryByText(B)).toBeNull()
})

test('compartilhar: a pessoa escolhida em "Pessoa" vai no PUT', async () => {
  const writes = hub({ read: view() })
  await open()
  const button = await screen.findByRole('button', { name: 'Compartilhar' })
  expect(button).toHaveProperty('disabled', true)
  await pickOption('Pessoa', 'Caio Mota')
  fireEvent.click(button)
  await waitFor(() => expect(writes).toEqual([['PUT', CAIO.personId]]))
})

test('compartilhar recusado: a frase de quem não constrói fica junto do campo', async () => {
  hub({ read: view() }, () => refusal('PROJECT_PERSON_NOT_BUILDER'))
  await open()
  await pickOption('Pessoa', 'Caio Mota')
  fireEvent.click(screen.getByRole('button', { name: 'Compartilhar' }))
  const said = await screen.findByRole('alert')
  const { phrase, action } = FAILURES.PROJECT_PERSON_NOT_BUILDER
  expect(said.textContent).toBe([phrase, action].filter(Boolean).join(' '))
})

test('tirar: o diálogo diz o que acontece, confirmar manda o DELETE e a pessoa sai', async () => {
  const writes = hub({ read: view() })
  await open()
  fireEvent.click(await screen.findByRole('button', { name: 'Tirar: Bia Lopes' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toContain('Tirar Bia Lopes do Projeto?')
  expect(dialog.textContent).toContain('A próxima ação dele neste Projeto é recusada.')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Tirar' }))
  await waitFor(() => expect(screen.queryByText('Bia Lopes')).toBeNull())
  expect(writes).toEqual([['DELETE', BIA.personId]])
})

/** Each button in `scope`, by accessible name, with whether it is off. */
function buttons(scope: Awaited<ReturnType<typeof table>>) {
  return scope
    .queryAllByRole('button')
    .map((button) => [button.getAttribute('aria-label'), button.hasAttribute('disabled')])
}

// #1659: who received the Projeto sees both actions off, and the sentence saying who can.
test('quem foi compartilhada: "Compartilhar" e "Tirar" à vista e desligados, com a frase de quem pode', async () => {
  const people = [
    { ...DORA, creator: true, mayRemove: false },
    { ...BIA, creator: false, mayRemove: false },
    { ...CAIO, creator: false, mayRemove: false },
  ]
  const writes = hub({ read: view({ people, mayShare: false, mayShareWith: [] }) })
  await open()
  const rows = await table()
  expect(buttons(rows)).toEqual([
    ['Tirar: Bia Lopes', true],
    ['Tirar: Caio Mota', true],
  ])
  const share = screen.getByRole('button', { name: 'Compartilhar' })
  expect(share).toHaveProperty('disabled', true)
  expect(screen.queryByLabelText('Pessoa')).toBeNull()
  const order = screen.getByText(A).compareDocumentPosition(screen.getByRole('table'))
  expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.queryByText(B)).toBeNull()
  fireEvent.click(share)
  fireEvent.click(rows.getByRole('button', { name: 'Tirar: Bia Lopes' }))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(writes).toEqual([])
})

test('quem foi compartilhada, sem ninguém marcado como criador: a frase não fala em quem criou', async () => {
  const people = [
    { ...BIA, creator: false, mayRemove: false },
    { ...CAIO, creator: false, mayRemove: false },
  ]
  hub({ read: view({ people, mayShare: false, mayShareWith: [] }) })
  await open()
  expect(buttons(await table())).toEqual([
    ['Tirar: Bia Lopes', true],
    ['Tirar: Caio Mota', true],
  ])
  expect(screen.getByRole('button', { name: 'Compartilhar' })).toHaveProperty('disabled', true)
  expect(screen.getByText(B)).toBeTruthy()
  expect(screen.queryByText(A)).toBeNull()
})

test('todos já dentro: sem "Compartilhar", e "Tirar" nas linhas que o Hub deixa tirar', async () => {
  const people = [
    { ...DORA, creator: true, mayRemove: true },
    { ...BIA, creator: false, mayRemove: true },
  ]
  hub({ read: view({ people, mayShareWith: [] }) })
  await open()
  expect((await table()).getByRole('button', { name: 'Tirar: Bia Lopes' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Tirar: Dora Neves' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Compartilhar' })).toBeNull()
  expect(screen.queryByLabelText('Pessoa')).toBeNull()
  expect(screen.queryByText(A)).toBeNull()
  expect(screen.queryByText(B)).toBeNull()
})

test('um Projeto sem ninguém: a frase de quem o vê', async () => {
  hub({ read: view({ people: [] }) })
  await open()
  expect(await screen.findByText('Só o dono e os administradores veem este Projeto.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Compartilhar' })).toBeTruthy()
})

test('carregando: o estado "Carregando", sem frase', async () => {
  hub({ read: view() })
  server.use(
    http.get(`*${PEOPLE}`, async () => {
      await delay('infinite')
      return HttpResponse.json(view())
    }),
  )
  await open()
  expect(screen.getByRole('status', { name: 'Carregando' }).textContent).toBe('')
})

test('o Projeto que o Hub não acha: a página de não encontrado', async () => {
  hub({ read: view() })
  server.use(http.get(`*${PEOPLE}`, () => refusal('NOT_FOUND')))
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [ADDRESS] }))} />)
  expect(await screen.findByRole('heading', { name: FAILURES.NOT_FOUND.phrase })).toBeTruthy()
})
