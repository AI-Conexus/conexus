import { getCompany, listInvitations, listMembers } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { ANA, COMPANY, libraryRefusal } from '../../../platform/fixtures.ts'
import { hubServer, memberView, refusal, sessionRead } from '../../../platform/test-hub.tsx'
import { COMPANY_ACCESS_NONE } from '../../../platform/test-hub-access.tsx'
import { mayOf } from '../../../platform/test-may.ts'

const server = hubServer()

const DAVI = { personId: 'person-davi', name: 'Davi Costa', email: 'davi@example.test' }
const UNCONFIRMED = 'Não confirmamos a mudança. Veja a lista.'

/**
 * Ana, owner with Davi, a member she may promote or take out; she may also leave. Every write is
 * recorded, the people list is read again from `members` after a 204 or a 200.
 */
function hub(
  answers: { remove?: () => Response; change?: () => Response; leave?: () => Response } = {},
) {
  const members = [
    memberView({
      ...ANA,
      personId: ANA.id,
      role: 'owner',
      mayRemove: true,
      mayChangeTo: ['admin', 'member'],
      invitationsSent: 2,
    }),
    memberView({
      ...DAVI,
      role: 'member',
      mayRemove: true,
      mayChangeTo: ['owner', 'admin'],
      invitationsSent: 1,
    }),
  ]
  const writes: { method: string; url: string; body?: unknown }[] = []
  server.use(
    sessionRead(() => ANA),
    COMPANY_ACCESS_NONE,
    http.get(`*/api/companies/${COMPANY.id}`, () =>
      HttpResponse.json(
        getCompany.success.body.parse({
          company: COMPANY,
          role: 'owner',
          mayInviteAs: [],
          may: mayOf('owner'),
        }),
      ),
    ),
    http.get(`*/api/companies/${COMPANY.id}/members`, () =>
      HttpResponse.json(listMembers.success.body.parse({ members, next: { kind: 'END' } })),
    ),
    http.get(`*/api/companies/${COMPANY.id}/invitations`, () =>
      HttpResponse.json(
        listInvitations.success.body.parse({ invitations: [], next: { kind: 'END' } }),
      ),
    ),
    http.get('*/api/auth/organization/list-members', ({ request }) => {
      const value = new URL(request.url).searchParams.get('filterValue')
      return HttpResponse.json({
        members: [{ id: `member-of-${value}`, role: 'member' }],
        total: 1,
      })
    }),
    http.post('*/api/auth/organization/remove-member', async ({ request }) => {
      const body = Object(await request.json())
      writes.push({ method: 'remove-member', url: String(body.memberIdOrEmail) })
      return (answers.remove ?? (() => HttpResponse.json({ member: {} })))()
    }),
    http.post('*/api/auth/organization/leave', async ({ request }) => {
      const body = Object(await request.json())
      writes.push({ method: 'leave', url: String(body.organizationId) })
      return (answers.leave ?? (() => HttpResponse.json({ id: 'member' })))()
    }),
    http.put(`*/api/companies/${COMPANY.id}/members/:personId`, async ({ request, params }) => {
      writes.push({ method: 'PUT', url: String(params.personId), body: await request.json() })
      return (answers.change ?? (() => HttpResponse.json({ member: members[1] })))()
    }),
  )
  return { writes, members }
}

async function pickAdmin() {
  fireEvent.click(await screen.findByLabelText('Papel'))
  const option = await screen.findByRole('option', { name: 'Administrador' })
  for (const event of [
    fireEvent.pointerDown,
    fireEvent.mouseDown,
    fireEvent.pointerUp,
    fireEvent.mouseUp,
    fireEvent.click,
  ]) {
    event(option)
  }
}

async function confirmLeaving() {
  fireEvent.click(await screen.findByRole('button', { name: 'Sair da empresa' }))
  const dialog = await screen.findByRole('alertdialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Sair da empresa' }))
}

function open() {
  const conexus = createConexus(
    createMemoryHistory({ initialEntries: [`/${COMPANY.nickname}/settings/people`] }),
  )
  render(<Conexus conexus={conexus} />)
  return conexus.router
}

test('cada linha oferece só o que o Hub diz: Davi pode mudar e sair; Ana, a dona, "Sair da empresa"', async () => {
  hub()
  open()
  for (const name of [
    'Mudar papel: Davi Costa',
    'Tirar da empresa: Davi Costa',
    'Sair da empresa',
  ]) {
    expect(await screen.findByRole('button', { name })).toBeTruthy()
  }
})

test('tirar: a confirmação diz que a conta continua e quantos convites cancelam; confirmar manda o remove-member', async () => {
  const { writes } = hub()
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Tirar da empresa: Davi Costa' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toContain('Tirar Davi Costa de Empresa Teste?')
  expect(dialog.textContent).toContain(
    'Perde o acesso agora. A conta continua. O convite que Davi Costa enviou será cancelado.',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Tirar da empresa' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(writes).toEqual([{ method: 'remove-member', url: `member-of-${DAVI.personId}` }])
})

test('mudar papel: a lista traz o atual e os que o Hub oferece, e o pedido leva o papel visto', async () => {
  const { writes } = hub()
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Mudar papel: Davi Costa' }))
  expect((await screen.findByRole('alertdialog')).textContent).toContain('Papel atual: Membro.')
  expect(screen.getByRole('button', { name: 'Mudar papel' })).toHaveProperty('disabled', true)
  await pickAdmin()
  fireEvent.click(screen.getByRole('button', { name: 'Mudar papel' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(writes).toEqual([
    {
      method: 'PUT',
      url: DAVI.personId,
      body: { from: { role: 'member' }, set: { role: 'admin' } },
    },
  ])
})

test('recusa nomeada: a frase do Hub no diálogo, que fica aberto', async () => {
  hub({ change: () => refusal('LAST_OWNER') })
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Mudar papel: Davi Costa' }))
  await pickAdmin()
  fireEvent.click(screen.getByRole('button', { name: 'Mudar papel' }))
  expect(await screen.findByText(/A empresa precisa de pelo menos um dono\./)).toBeTruthy()
  expect(screen.getByRole('alertdialog')).toBeTruthy()
})

test('o papel mudou depois que a tela leu: o diálogo diz, o botão mostra o atual e nada é enviado de novo', async () => {
  const { writes, members } = hub({ change: () => refusal('WRITE_STALE') })
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Mudar papel: Davi Costa' }))
  await pickAdmin()
  Object.assign(Object(members[1]), { role: 'owner', mayChangeTo: ['admin', 'member'] })
  fireEvent.click(screen.getByRole('button', { name: 'Mudar papel' }))
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Isto mudou depois que você abriu. Sua alteração não foi salva.',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Ver como está agora' }))
  await waitFor(() => expect(screen.getByLabelText('Papel').textContent).toBe('Dono'))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('button', { name: 'Mudar papel' })).toHaveProperty('disabled', true)
  expect(writes).toHaveLength(1)
})

test('resposta que não se confirma: a frase de não confirmado, nunca a do Hub', async () => {
  hub({ remove: () => new HttpResponse(null, { status: 503 }) })
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Tirar da empresa: Davi Costa' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Tirar da empresa' }))
  expect(await screen.findByText(UNCONFIRMED)).toBeTruthy()
})

test('sair: a dona sai, a página da empresa vai embora e a tela inicial abre', async () => {
  const { writes } = hub()
  const router = open()
  fireEvent.click(await screen.findByRole('button', { name: 'Sair da empresa' }))
  expect((await screen.findByRole('alertdialog')).textContent).toContain('Sair de Empresa Teste?')
  const dialog = await screen.findByRole('alertdialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Sair da empresa' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  await waitFor(() => expect(router.state.status).toBe('idle'))
  expect(writes).toEqual([{ method: 'leave', url: COMPANY.id }])
})

test('o último dono: a recusa da biblioteca diz a frase e a ação no diálogo', async () => {
  hub({ leave: () => libraryRefusal('YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER') })
  open()
  await confirmLeaving()
  expect(await screen.findByText(/A empresa ficaria sem dono\./)).toBeTruthy()
})
