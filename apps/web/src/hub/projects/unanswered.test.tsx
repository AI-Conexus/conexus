import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../main.tsx'
import { COMPANY } from '../../platform/fixtures.ts'
import type { ProjectsView } from '../../platform/test-hub.tsx'
import { hubServer, memberView, PEDIDOS, projectsRead, refusal } from '../../platform/test-hub.tsx'
import { versionsRead, versionView } from '../../platform/test-hub-versions.tsx'
import { UNANSWERED_TEXT } from './unanswered.tsx'

// The Projeto whose published app nobody answers for (card of step C, U4, C4.3 and C4.4).

const server = hubServer()
const PUBLISHER = `*/api/companies/${COMPANY.id}/projects/${PEDIDOS.id}/app/publisher`
const DORA = memberView({
  personId: 'person-dora',
  name: 'Dora Reis',
  email: 'dora@example.test',
  role: 'developer',
})

function projectOf(fields: Partial<ProjectsView>) {
  const view: ProjectsView = {
    projects: [PEDIDOS],
    databaseReady: true,
    mayDelete: true,
    role: 'owner',
    appVersion: 3,
    publishedVersion: 3,
    unanswered: true,
    mayReassign: true,
    ...fields,
  }
  server.use(...projectsRead(view), versionsRead({ versions: [versionView(3)] }))
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/members`, () =>
      HttpResponse.json({ members: [DORA], next: { kind: 'END' } }),
    ),
  )
  render(
    <Conexus
      conexus={createConexus(
        createMemoryHistory({
          initialEntries: [`/companies/${COMPANY.id}/projects/${PEDIDOS.id}`],
        }),
      )}
    />,
  )
  return view
}

async function choose(label: string, option: string) {
  const box = await screen.findByRole('combobox', { name: label })
  await waitFor(() => expect(box.hasAttribute('data-disabled')).toBe(false))
  fireEvent.click(box)
  const item = await screen.findByRole('option', { name: option })
  for (const event of [
    fireEvent.pointerDown,
    fireEvent.mouseDown,
    fireEvent.pointerUp,
    fireEvent.mouseUp,
    fireEvent.click,
  ])
    event(item)
}

test('o Dono lê que ninguém responde pelo app e passa para Dora; o aviso some', async () => {
  const sent: unknown[] = []
  const view = projectOf({})
  server.use(
    http.put(PUBLISHER, async ({ request }) => {
      sent.push(await request.json())
      view.unanswered = false
      return new HttpResponse(null, { status: 204 })
    }),
  )
  expect(await screen.findByText(UNANSWERED_TEXT.notice)).toBeTruthy()
  const pass = screen.getByRole('button', { name: 'Passar' })
  expect(pass).toHaveProperty('disabled', true)
  await choose('Passar para…', 'Dora Reis')
  fireEvent.click(pass)
  await waitFor(() => expect(screen.queryByText(UNANSWERED_TEXT.notice)).toBeNull())
  expect(sent).toEqual([{ personId: 'person-dora' }])
})

test.each([
  ['MEMBER_NOT_FOUND', 'Essa pessoa não está mais na empresa. Recarregue a página.'],
  [
    'APP_PUBLISHER_NOT_IN_ROLE',
    'Essa pessoa não pode responder pelo app: o papel dela não publica apps.',
  ],
  [
    'APP_PUBLISHER_NOT_REACHED',
    'Essa pessoa não pode responder pelo app: ela não tem acesso a todos os dados que ele usa.',
  ],
] as const)('a recusa %s do Hub aparece ao lado do botão', async (code, sentence) => {
  projectOf({})
  server.use(http.put(PUBLISHER, () => refusal(code)))
  await choose('Passar para…', 'Dora Reis')
  fireEvent.click(screen.getByRole('button', { name: 'Passar' }))
  expect(await screen.findByText(sentence)).toBeTruthy()
})

test('quem não decide lê o aviso sem o botão; com quem responda, nada aparece', async () => {
  projectOf({ mayDelete: false, role: 'member', mayReassign: false })
  expect(await screen.findByText(UNANSWERED_TEXT.notice)).toBeTruthy()
  expect(screen.queryByRole('combobox', { name: 'Passar para…' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Passar' })).toBeNull()
})

test('com quem responda pelo app, nenhum aviso', async () => {
  projectOf({ unanswered: false })
  expect(await screen.findByRole('link', { name: 'Abrir app' })).toBeTruthy()
  expect(screen.queryByText(UNANSWERED_TEXT.notice)).toBeNull()
})
