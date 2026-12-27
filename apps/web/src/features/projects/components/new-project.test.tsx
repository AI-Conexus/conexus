import { createProject, FAILURES, ProjectSummary } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { COMPANY } from '../../../platform/fixtures.ts'
import {
  hubServer,
  PEDIDOS,
  PEDIDOS_ADDRESS,
  PEDIDOS_PREVIEW_ADDRESS,
  projectsRead,
  refusal,
} from '../../../platform/test-hub.tsx'

const server = hubServer()
const HOME = `/${COMPANY.nickname}`
const NOVO = ProjectSummary.parse({
  id: 'q'.repeat(32),
  name: 'Estoque',
  addressName: 'estoque',
  createdAt: '2026-10-28T12:00:00.000Z',
  appVersion: null,
  publishedVersion: null,
})

/** The company's Projects as `projects`; the Projeto written is `NOVO`, unless `answer` says otherwise. */
function hub(answer?: () => Response | Promise<Response>) {
  const sent: unknown[] = []
  server.use(
    ...projectsRead({
      projects: [PEDIDOS, NOVO],
      databaseReady: true,
      mayDelete: true,
      role: 'member',
    }),
    http.post(`*/api/companies/${COMPANY.id}/projects`, async ({ request }) => {
      sent.push(await request.json())
      return (
        answer?.() ??
        HttpResponse.json(
          createProject.success.body.parse({
            project: {
              ...NOVO,
              mayDelete: true,
              mayPublish: true,
              address: PEDIDOS_ADDRESS,
              previewAddress: PEDIDOS_PREVIEW_ADDRESS,
              appVersion: null,
              publishedVersion: null,
            },
          }),
          { status: 201 },
        )
      )
    }),
  )
  const conexus = createConexus(createMemoryHistory({ initialEntries: [`${HOME}/projects`] }))
  render(<Conexus conexus={conexus} />)
  return { sent, router: conexus.router }
}

async function openDialog() {
  // The screen swaps its loading <main> for the real one: ask the page again, never keep the first <main> found.
  const button = await waitFor(() =>
    within(screen.getByRole('main')).getByRole('button', { name: 'Novo projeto' }),
  )
  fireEvent.click(button)
  return within(await screen.findByRole('dialog', { name: 'Novo projeto' }))
}

function name(dialog: ReturnType<typeof within>, text: string) {
  fireEvent.change(dialog.getByLabelText('Nome do projeto'), { target: { value: text } })
}

test('Novo projeto: abre o diálogo, o nome cria o Projeto e a pessoa chega na página dele', async () => {
  const { sent, router } = hub()
  const dialog = await openDialog()
  expect(dialog.getByText('Um Projeto precisa só de um nome, por enquanto.')).toBeTruthy()
  const described = screen
    .getByRole('dialog', { name: 'Novo projeto' })
    .getAttribute('aria-describedby')
  expect(document.getElementById(described ?? '')?.textContent).toBe(
    'Um Projeto precisa só de um nome, por enquanto.',
  )
  name(dialog, 'Estoque')
  expect(await dialog.findByText('estoque--empresa-teste.apps.example.test')).toBeTruthy()
  fireEvent.click(dialog.getByRole('button', { name: 'Criar projeto' }))
  await waitFor(
    () => expect(router.state.location.pathname).toBe(`${HOME}/projects/${NOVO.addressName}`),
    {
      timeout: 5000,
    },
  )
  expect(sent).toEqual([{ name: 'Estoque' }])
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Novo projeto' })).toBeNull(), {
    timeout: 5000,
  })
  expect(document.activeElement).not.toBe(screen.queryByRole('button', { name: 'Novo projeto' }))
  await waitFor(() => expect(router.state.status).toBe('idle'))
})

test('enquanto o Hub responde, o botão diz Criando…', async () => {
  const held = Promise.withResolvers<void>()
  const { router } = hub(async () => {
    await held.promise
    return refusal('PROJECT_NAME_TAKEN')
  })
  const dialog = await openDialog()
  name(dialog, 'Estoque')
  fireEvent.click(dialog.getByRole('button', { name: 'Criar projeto' }))
  expect(await dialog.findByRole('button', { name: 'Criando…' }, { timeout: 5000 })).toBeTruthy()
  held.resolve()
  expect(
    await dialog.findByRole('button', { name: 'Criar projeto' }, { timeout: 5000 }),
  ).toBeTruthy()
  expect(router.state.location.pathname).toBe(`${HOME}/projects`)
})

test('um nome já usado: a frase no campo do nome, e o diálogo fica aberto', async () => {
  const { router } = hub(() => refusal('PROJECT_NAME_TAKEN'))
  const dialog = await openDialog()
  name(dialog, 'Pedidos')
  fireEvent.click(dialog.getByRole('button', { name: 'Criar projeto' }))
  expect(await dialog.findByText(FAILURES.PROJECT_NAME_TAKEN.phrase, { exact: false })).toBeTruthy()
  await waitFor(() =>
    expect(dialog.getByLabelText('Nome do projeto').getAttribute('aria-invalid')).toBe('true'),
  )
  expect(router.state.location.pathname).toBe(`${HOME}/projects`)
})

test('uma criação cujo fim não se sabe: "Não confirmamos a criação. Tente de novo.", letra por letra', async () => {
  hub(() => HttpResponse.error())
  const dialog = await openDialog()
  name(dialog, 'Pedidos')
  fireEvent.click(dialog.getByRole('button', { name: 'Criar projeto' }))
  expect(
    await dialog.findByText('Não confirmamos a criação. Tente de novo.', {}, { timeout: 5000 }),
  ).toBeTruthy()
})

test('Cancelar fecha o diálogo sem criar', async () => {
  const { sent } = hub()
  const dialog = await openDialog()
  fireEvent.click(dialog.getByRole('button', { name: 'Cancelar' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Novo projeto' })).toBeNull())
  expect(sent).toEqual([])
})
