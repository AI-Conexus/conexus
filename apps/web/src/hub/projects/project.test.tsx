import { deleteProject } from '@conexus/hub-api'
import { createMemoryHistory } from '@tanstack/react-router'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../main.tsx'
import { COMPANY } from '../../platform/fixtures.ts'
import {
  hubServer,
  PEDIDOS,
  PEDIDOS_ADDRESS,
  PEDIDOS_PREVIEW_ADDRESS,
  projectsRead,
  refusal,
} from '../../platform/test-hub.tsx'
import { publishedVersion, versionView } from '../../platform/test-hub-versions.tsx'
import { NO_PROJECTS_TITLE } from './project-state.ts'

const server = hubServer()
const PROJECT = `/companies/${COMPANY.id}/projects/${PEDIDOS.id}`
const ABOUT = `${PROJECT}/about`
const UNCONFIRMED = 'Não confirmamos a exclusão. Veja a lista.'

/** The Hub with Pedidos; the delete is answered by `answer`, and a 204 takes Pedidos out. */
function hub(answer: () => Response | Promise<Response>, mayDelete = true) {
  const view = { projects: [PEDIDOS], databaseReady: true, mayDelete }
  const sent: unknown[] = []
  server.use(
    ...projectsRead(view),
    http.delete(`*/api/companies/${COMPANY.id}/projects/:projectId`, async ({ request }) => {
      sent.push(await request.json())
      const response = await answer()
      if (response.status === 204) view.projects = []
      return response
    }),
  )
  return sent
}

async function open() {
  const conexus = createConexus(createMemoryHistory({ initialEntries: [ABOUT] }))
  render(<Conexus conexus={conexus} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Apagar Projeto' }))
  await screen.findByRole('alertdialog')
  return conexus.router
}

function confirm(name = PEDIDOS.name) {
  fireEvent.change(screen.getByLabelText('Digite o nome do Projeto'), { target: { value: name } })
  fireEvent.click(screen.getByRole('button', { name: 'Apagar Projeto' }))
}

function done() {
  return new HttpResponse(null, { status: 204 })
}

test('o Projeto mostra o nome e a data, e o dono vê "Apagar Projeto"', async () => {
  hub(done)
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [ABOUT] }))} />)
  expect(await screen.findByText('Criado em 17/10/2026')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Apagar Projeto' })).toBeTruthy()
})

test('o nome do Projeto é um título por largura, com o nome inteiro no title, em cada aba', async () => {
  hub(done)
  const conexus = createConexus(createMemoryHistory({ initialEntries: [PROJECT] }))
  render(<Conexus conexus={conexus} />)
  // The top bar's, shown under `md`, and the area's, read from `md` (the sidebar draws the name); CSS hides the other.
  const titles = await screen.findAllByRole('heading', { name: 'Pedidos' })
  expect(titles).toHaveLength(2)
  for (const title of titles) expect(title.getAttribute('title')).toBe('Pedidos')
  expect(screen.getByRole('tablist', { name: 'Projeto' })).toBeTruthy()
  fireEvent.click(screen.getByRole('tab', { name: 'Código' }))
  await waitFor(() => expect(conexus.router.state.status).toBe('idle'))
  expect(screen.getAllByRole('heading', { name: 'Pedidos' })).toHaveLength(2)
})

test('o membro vê o Sobre sem "Apagar Projeto", e quem pode apagar', async () => {
  hub(done, false)
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [ABOUT] }))} />)
  expect(await screen.findByText('Criado em 17/10/2026')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Apagar Projeto' })).toBeNull()
  expect(
    screen.getByText('Só o dono ou quem administra a empresa pode apagar o Projeto.'),
  ).toBeTruthy()
})

for (const role of ['owner', 'admin', 'member'] as const) {
  test(`${role}: o endereço da Prévia e "Abrir app", um link para https://<endereço>/`, async () => {
    server.use(
      ...projectsRead({
        projects: [PEDIDOS],
        databaseReady: true,
        mayDelete: false,
        role,
        appVersion: 1,
        publishedVersion: 1,
      }),
    )
    render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [PROJECT] }))} />)
    expect(await screen.findByText(PEDIDOS_PREVIEW_ADDRESS)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Abrir app' }).getAttribute('href')).toBe(
      `https://${PEDIDOS_ADDRESS}/`,
    )
  })
}

test('Abrir app abre aba nova', async () => {
  server.use(
    ...projectsRead({
      projects: [PEDIDOS],
      databaseReady: true,
      mayDelete: true,
      appVersion: 1,
      publishedVersion: 1,
    }),
  )
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [PROJECT] }))} />)
  const link = await screen.findByRole('link', { name: 'Abrir app' })
  expect(link.getAttribute('target')).toBe('_blank')
  expect(link.getAttribute('rel')).toBe('noopener noreferrer')
})

test('antes do primeiro app, o topo não mostra "Abrir app"', async () => {
  server.use(...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: true }))
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [PROJECT] }))} />)
  expect(await screen.findAllByRole('heading', { name: 'Pedidos' })).not.toHaveLength(0)
  expect(screen.queryByRole('link', { name: 'Abrir app' })).toBeNull()
})

const PUBLISH_PATH = `*/api/companies/${COMPANY.id}/projects/${PEDIDOS.id}/published-version`

test('o alto do Projeto: a versão, Abrir app e Publicar, nessa ordem', async () => {
  const view: Parameters<typeof projectsRead>[0] = {
    projects: [PEDIDOS],
    databaseReady: true,
    mayDelete: true,
    appVersion: null,
  }
  const sent: unknown[] = []
  server.use(
    ...projectsRead(view),
    http.put(PUBLISH_PATH, async ({ request }) => {
      sent.push(await request.json())
      view.publishedVersion = view.appVersion
      return publishedVersion(versionView(7, { live: true, published: true }))
    }),
  )
  const conexus = createConexus(createMemoryHistory({ initialEntries: [PROJECT] }))
  render(<Conexus conexus={conexus} />)
  // Sem versão na Prévia: nem Publicar nem Abrir app.
  expect(await screen.findAllByRole('heading', { name: 'Pedidos' })).not.toHaveLength(0)
  expect(screen.queryByRole('button', { name: 'Publicar' })).toBeNull()
  expect(screen.queryByRole('link', { name: 'Abrir app' })).toBeNull()
  // A Prévia na 7 e nada publicado: o Publicar, e o Abrir app segue fora.
  view.appVersion = 7
  await act(() => conexus.queryClient.invalidateQueries())
  fireEvent.click(await screen.findByRole('button', { name: 'Publicar' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toContain('Publicar a versão 7?')
  expect(dialog.textContent).toContain('Quem abrir o app passa a ver esta versão.')
  expect(screen.queryByRole('link', { name: 'Abrir app' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Publicar a versão 7' }))
  // As duas iguais: o texto no lugar do botão, e o Abrir app.
  expect(await screen.findByText('Versão 7 · publicada')).toBeTruthy()
  expect(sent).toEqual([{ number: 7 }])
  expect(screen.queryByRole('button', { name: 'Publicar' })).toBeNull()
  expect((await screen.findByRole('link', { name: 'Abrir app' })).getAttribute('href')).toBe(
    `https://${PEDIDOS_ADDRESS}/`,
  )
  // A Prévia anda para a 8: a publicada fica na 7, o Publicar volta e o Abrir app continua.
  view.appVersion = 8
  await act(() => conexus.queryClient.invalidateQueries())
  const publish = await screen.findByRole('button', { name: 'Publicar' })
  expect(screen.queryByText('Versão 7 · publicada')).toBeNull()
  const status = screen.getByText('Versão 8 · não publicada')
  const open = screen.getByRole('link', { name: 'Abrir app' })
  expect(status.compareDocumentPosition(open) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(open.compareDocumentPosition(publish) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('o alto do Projeto: a versão sumiu ao publicar, a frase fica abaixo do alto e some ao reabrir', async () => {
  server.use(
    ...projectsRead({
      projects: [PEDIDOS],
      databaseReady: true,
      mayDelete: true,
      appVersion: 7,
    }),
    http.put(PUBLISH_PATH, () => refusal('APP_VERSION_NOT_FOUND')),
  )
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [PROJECT] }))} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Publicar' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Publicar a versão 7' }))
  expect((await screen.findByRole('alert')).textContent).toBe('Essa versão não existe mais.')
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: 'Publicar' }))
  await screen.findByRole('alertdialog')
  expect(screen.queryByText('Essa versão não existe mais.')).toBeNull()
})

test('um Projeto sem endereço, feito na 7.x: nem o endereço nem "Abrir app"', async () => {
  server.use(
    ...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: true, address: null }),
  )
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [ABOUT] }))} />)
  expect(await screen.findByText('Criado em 17/10/2026')).toBeTruthy()
  expect(screen.queryByText(/Endereço do app:/)).toBeNull()
  expect(screen.queryByRole('link', { name: 'Abrir app' })).toBeNull()
})

test('um Projeto que o Hub não acha: a página de "não encontrado"', async () => {
  hub(done)
  render(
    <Conexus
      conexus={createConexus(
        createMemoryHistory({
          initialEntries: [`/companies/${COMPANY.id}/projects/${'z'.repeat(32)}`],
        }),
      )}
    />,
  )
  expect(
    await screen.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
  ).toBeTruthy()
})

test('vazio: "Apagar Pedidos?", "Isto não se desfaz.", o campo com o foco e Apagar Projeto desligado', async () => {
  hub(done)
  await open()
  const dialog = screen.getByRole('alertdialog')
  expect(screen.getByRole('heading', { name: 'Apagar Pedidos?' })).toBeTruthy()
  expect(dialog.textContent).toContain('Isto não se desfaz.')
  const field = screen.getByLabelText('Digite o nome do Projeto')
  await waitFor(() => expect(document.activeElement).toBe(field))
  expect(screen.getByRole('button', { name: 'Apagar Projeto' })).toHaveProperty('disabled', true)
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
})

test('um nome diferente não confirma, nem com Enter', async () => {
  const sent = hub(done)
  await open()
  const field = screen.getByLabelText('Digite o nome do Projeto')
  fireEvent.change(field, { target: { value: 'pedidos' } })
  expect(screen.getByRole('button', { name: 'Apagar Projeto' })).toHaveProperty('disabled', true)
  const form = field.closest('form')
  if (form === null) throw new Error('the confirmation form is missing')
  fireEvent.submit(form)
  await screen.findByText('O nome não confere.')
  expect(sent).toHaveLength(0)
})

test('204: leva o nome, vai à lista e diz "Projeto apagado."', async () => {
  const sent = hub(done)
  const router = await open()
  confirm()
  expect(await screen.findByText('Projeto apagado.')).toBeTruthy()
  expect(sent).toEqual([deleteProject.input.body.parse({ name: 'Pedidos' })])
  expect(screen.getByText(NO_PROJECTS_TITLE)).toBeTruthy()
  expect(screen.queryByRole('alertdialog')).toBeNull()
  await waitFor(() => expect(router.state.location.search).toEqual({}))
  await waitFor(() => expect(router.state.status).toBe('idle'))
})

test('na espera: "Apagando…", o diálogo aberto e Cancelar desligado', async () => {
  const held = Promise.withResolvers<void>()
  hub(async () => {
    await held.promise
    return refusal('PROJECT_NAME_MISMATCH')
  })
  await open()
  confirm()
  expect(await screen.findByRole('button', { name: 'Apagando…' })).toHaveProperty('disabled', true)
  expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveProperty('disabled', true)
  expect(screen.getByRole('alertdialog')).toBeTruthy()
  held.resolve()
  await screen.findByText('O nome não confere.')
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
    expect(screen.getByLabelText('Digite o nome do Projeto')).toHaveProperty('value', 'Pedidos')
  })
}

test('422: "O nome não confere." no campo', async () => {
  hub(() => refusal('PROJECT_NAME_MISMATCH'))
  await open()
  confirm()
  expect(await screen.findByText('O nome não confere.')).toBeTruthy()
  await waitFor(() =>
    expect(screen.getByLabelText('Digite o nome do Projeto').getAttribute('aria-invalid')).toBe(
      'true',
    ),
  )
})

test('404: fecha e vai à lista, sem "Projeto apagado."', async () => {
  hub(() => refusal('NOT_FOUND'))
  const router = await open()
  confirm()
  expect(await screen.findByRole('heading', { name: 'Todos os projetos' })).toBeTruthy()
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(screen.queryByText('Projeto apagado.')).toBeNull()
  expect(router.state.location.pathname).toBe(`/companies/${COMPANY.id}/projects`)
})

test('o aviso de apagar diz que o app, o banco e as versões vão junto', async () => {
  hub(done)
  await open()
  expect(screen.getByRole('alertdialog').textContent).toContain(
    'O app, o banco dele e as versões vão junto com o Projeto.',
  )
})
