import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../platform/fixtures.ts'
import { refusal } from '../../platform/test-hub.tsx'
import { bodyRows, EXPIRED, hub, open, PENDING, sectionOf, server } from './test-people.tsx'

test('sem convites pendentes: a frase "Nenhum convite pendente."', async () => {
  hub({ role: 'owner', mayInviteAs: ['admin'], invitations: [] })
  open()
  const pending = within(
    sectionOf(await screen.findByRole('heading', { name: 'Convites pendentes' })),
  )
  expect(pending.getByText('Nenhum convite pendente.')).toBeTruthy()
  expect(pending.queryAllByRole('table')).toEqual([])
})

test('convites: o vivo diz "Vence em" com dia e hora no fuso de quem lê; o vencido diz "Vencido" e oferece "Convidar de novo"', async () => {
  hub({ role: 'owner', mayInviteAs: ['admin', 'member'], invitations: [PENDING, EXPIRED] })
  open()
  const pending = within(
    sectionOf(await screen.findByRole('heading', { name: 'Convites pendentes' })),
  )
  expect(bodyRows(pending).map((row) => row.textContent)).toEqual([
    'bia@example.testVence em 17/10/2099, 09:00AdministradorReenviarCancelar',
    'eva@example.testVencidoMembroReenviarCancelar',
  ])
  expect(pending.getAllByRole('button').map((button) => button.textContent)).toEqual([
    'Reenviar',
    'Cancelar',
    'Reenviar',
    'Cancelar',
  ])
})

test('"Reenviar" pede à biblioteca o mesmo e-mail e papel com resend, e a lista é lida de novo', async () => {
  const { reads, sent } = hub({
    role: 'owner',
    mayInviteAs: ['admin', 'member'],
    invitations: [EXPIRED],
    answer: () => HttpResponse.json({ id: 'n'.repeat(32), status: 'pending' }),
  })
  open()
  fireEvent.click(
    await screen.findByRole('button', { name: 'Reenviar convite para eva@example.test' }),
  )
  // The two lists are read side by side, in no set order: each is read once more after the send.
  await waitFor(() => expect(reads.length).toBe(4))
  expect([reads.slice(0, 2).sort(), reads.slice(2).sort()]).toEqual([
    ['invitations', 'members'],
    ['invitations', 'members'],
  ])
  expect(sent.map(({ body }) => body)).toEqual([
    { email: 'eva@example.test', role: 'member', organizationId: COMPANY.id, resend: true },
  ])
})

test('"Reenviar" recusado: a frase da recusa na linha do convite', async () => {
  hub({
    role: 'owner',
    mayInviteAs: ['admin', 'member'],
    invitations: [EXPIRED],
    answer: () =>
      HttpResponse.json(
        { code: 'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION', message: 'x' },
        { status: 400 },
      ),
  })
  open()
  fireEvent.click(
    await screen.findByRole('button', { name: 'Reenviar convite para eva@example.test' }),
  )
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toBe('Essa pessoa já está na empresa.')
  // The refusal stands in the row right under the invitation it belongs to.
  expect(alert.closest('tr')?.previousElementSibling?.textContent).toContain('eva@example.test')
})

test('cancelar pede o e-mail exato e cancela pela biblioteca; a recusa guarda o que se digitou', async () => {
  const { sent } = hub({
    role: 'owner',
    mayInviteAs: ['admin'],
    invitations: [PENDING],
    cancel: () =>
      HttpResponse.json(
        { code: 'YOU_ARE_NOT_ALLOWED_TO_CANCEL_THIS_INVITATION', message: 'x' },
        { status: 403 },
      ),
  })
  open()
  fireEvent.click(
    await screen.findByRole('button', { name: 'Cancelar convite para bia@example.test' }),
  )
  const confirmName = `Confirmar cancelamento de convite para ${PENDING.email}`
  fireEvent.click(screen.getByRole('button', { name: confirmName }))
  expect(await screen.findByText('Digite o e-mail do convite.')).toBeTruthy()
  expect(sent).toHaveLength(0)
  fireEvent.change(screen.getByLabelText('Confirmar e-mail'), { target: { value: PENDING.email } })
  fireEvent.click(screen.getByRole('button', { name: confirmName }))
  await waitFor(() => expect(sent.map(({ body }) => body)).toEqual([{ invitationId: PENDING.id }]))
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.getByLabelText('Confirmar e-mail')).toHaveProperty('value', PENDING.email)
})

test('as ações pequenas ficam na linha, em tabelas com nome (critério 27)', async () => {
  hub({ role: 'owner', mayInviteAs: ['admin', 'member'], invitations: [PENDING] })
  open()
  const people = within(sectionOf(await screen.findByRole('heading', { name: 'Pessoas' })))
  const davi = within(people.getByRole('row', { name: /Davi Costa/ }))
  expect(davi.getByRole('button', { name: 'Mudar papel: Davi Costa' })).toBeTruthy()
  const remove = davi.getByRole('button', { name: 'Tirar da empresa: Davi Costa' })
  expect(remove.className).toContain('text-danger-text')
  expect(remove.className).toContain('h-control-sm')
  expect(davi.getByRole('button', { name: 'Mudar papel: Davi Costa' }).className).toContain(
    'h-control-sm',
  )
  expect(davi.getByRole('button', { name: 'Mudar papel: Davi Costa' }).className).not.toContain(
    'text-danger-text',
  )
  expect(people.getByRole('table', { name: 'Pessoas' })).toBeTruthy()
  expect(people.getAllByRole('columnheader').map((head) => head.textContent)).toEqual([
    'Pessoa',
    'Papel',
    'Ações',
  ])
  const pending = within(
    sectionOf(await screen.findByRole('heading', { name: 'Convites pendentes' })),
  )
  const bia = within(pending.getByRole('row', { name: /bia@example.test/ }))
  expect(bia.getByRole('button', { name: 'Reenviar convite para bia@example.test' })).toBeTruthy()
  expect(bia.getByRole('button', { name: 'Cancelar convite para bia@example.test' })).toBeTruthy()
  expect(pending.getByRole('table', { name: 'Convites pendentes' })).toBeTruthy()
})

test('"Cancelar" um convite abre a confirmação numa linha sob o convite, na mesma tabela', async () => {
  hub({ role: 'owner', mayInviteAs: ['admin'], invitations: [PENDING] })
  open()
  fireEvent.click(
    await screen.findByRole('button', { name: 'Cancelar convite para bia@example.test' }),
  )
  const field = screen.getByLabelText('Confirmar e-mail')
  const table = field.closest('table')
  expect(table).not.toBeNull()
  expect(table).toBe(
    screen.getByRole('button', { name: 'Reenviar convite para bia@example.test' }).closest('table'),
  )
})

test('com a confirmação aberta, as ações do convite ficam travadas; "Voltar" fecha a linha e não há recusa', async () => {
  hub({ role: 'owner', mayInviteAs: ['admin'], invitations: [PENDING] })
  open()
  const cancel = await screen.findByRole('button', {
    name: 'Cancelar convite para bia@example.test',
  })
  fireEvent.click(cancel)
  const send = screen.getByRole('button', { name: 'Reenviar convite para bia@example.test' })
  expect(send).toHaveProperty('disabled', true)
  expect(cancel).toHaveProperty('disabled', true)
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.click(
    screen.getByRole('button', { name: 'Voltar sem cancelar convite para bia@example.test' }),
  )
  await waitFor(() => expect(screen.queryByLabelText('Confirmar e-mail')).toBeNull())
  expect(send).toHaveProperty('disabled', false)
})

test('enquanto um reenvio espera a resposta, as duas ações do convite ficam travadas', async () => {
  hub({ role: 'owner', mayInviteAs: ['admin'], invitations: [PENDING] })
  server.use(http.post('*/api/auth/organization/invite-member', () => new Promise(() => undefined)))
  open()
  fireEvent.click(
    await screen.findByRole('button', { name: 'Reenviar convite para bia@example.test' }),
  )
  const cancel = await screen.findByRole('button', {
    name: 'Cancelar convite para bia@example.test',
  })
  await waitFor(() => expect(cancel).toHaveProperty('disabled', true))
  expect(
    screen.getByRole('button', { name: 'Reenviar convite para bia@example.test' }).textContent,
  ).toBe('Enviando…')
})
