import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import type { LibraryRow } from '../../../platform/fixtures.ts'
import { ANA, COMPANY } from '../../../platform/fixtures.ts'
import {
  companyRead,
  hubServer,
  libraryInvitations,
  sessionRead,
} from '../../../platform/test-hub.tsx'

const server = hubServer()

/** The library's invitation row, as its `invite-member` answers it. */
function accepted() {
  return HttpResponse.json({ id: 'i'.repeat(32), status: 'pending' })
}

function refused(code: string, status: number) {
  return HttpResponse.json({ code, message: code }, { status })
}

type Sent = { body: unknown }

/** The Hub as a person of Empresa Teste sees it; `answer` replies to each invitation written. */
function hub(mayInviteAs: string[], answer: (body: Sent) => Response, listed: LibraryRow[] = []) {
  const sent: Sent[] = []
  server.use(
    sessionRead(() => ANA),
    ...companyRead({ role: 'owner', mayInviteAs }),
    libraryInvitations(() => listed),
    http.post('*/api/auth/organization/invite-member', async ({ request }) => {
      const one = { body: await request.json() }
      sent.push(one)
      return answer(one)
    }),
  )
  return sent
}

async function open() {
  const conexus = createConexus(
    createMemoryHistory({ initialEntries: [`/companies/${COMPANY.id}/settings/people`] }),
  )
  render(<Conexus conexus={conexus} />)
  return {
    email: await screen.findByLabelText('E-mail'),
    role: await screen.findByLabelText('Papel'),
  }
}

async function choose(role: string) {
  fireEvent.click(await screen.findByLabelText('Papel'))
  const option = await screen.findByRole('option', { name: role })
  fireEvent.pointerDown(option)
  fireEvent.mouseDown(option)
  fireEvent.pointerUp(option)
  fireEvent.mouseUp(option)
  fireEvent.click(option)
}

function send() {
  fireEvent.click(screen.getByRole('button', { name: 'Enviar convite' }))
}

test('o dono escolhe entre os três papéis; o administrador, entre dois', async () => {
  hub(['owner', 'admin', 'member'], () => refused('X', 500))
  const { role } = await open()
  fireEvent.click(role)
  expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
    'Dono',
    'Administrador',
    'Membro',
  ])
})

test('o administrador só vê Administrador e Membro, e começa no menos privilegiado', async () => {
  hub(['admin', 'member'], () => refused('X', 500))
  const { role } = await open()
  expect(role.textContent).toBe('Membro')
  fireEvent.click(role)
  expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
    'Administrador',
    'Membro',
  ])
})

test('começa no menos privilegiado mesmo que o Hub liste os papéis em outra ordem', async () => {
  hub(['member', 'owner', 'admin'], () => refused('X', 500))
  const { role } = await open()
  expect(role.textContent).toBe('Membro')
})

test('200: "Convite enviado para {e-mail}.", o formulário limpo e o pedido da biblioteca com e-mail, papel e empresa', async () => {
  const sent = hub(['owner', 'admin', 'member'], accepted)
  const { email } = await open()
  fireEvent.change(email, { target: { value: 'davi@example.test' } })
  await choose('Administrador')
  send()
  expect((await screen.findByRole('status')).textContent).toBe(
    'Convite enviado para davi@example.test.',
  )
  expect(sent.map((one) => one.body)).toEqual([
    { email: 'davi@example.test', role: 'admin', organizationId: COMPANY.id },
  ])
  await waitFor(() => expect(screen.getByLabelText('E-mail')).toHaveProperty('value', ''))
})

test('depois de um envio, um segundo envio com o e-mail vazio mostra o erro e não o aviso antigo', async () => {
  const sent = hub(['admin', 'member'], accepted)
  const { email } = await open()
  fireEvent.change(email, { target: { value: 'davi@example.test' } })
  send()
  expect((await screen.findByRole('status')).textContent).toBe(
    'Convite enviado para davi@example.test.',
  )
  await waitFor(() => expect(screen.getByLabelText('E-mail')).toHaveProperty('value', ''))
  send()
  expect(await screen.findByText('Escreva um e-mail.')).toBeTruthy()
  expect(screen.queryByRole('status')).toBeNull()
  expect(sent).toHaveLength(1)
})

test('e-mail inválido: o erro no campo e nenhum pedido', async () => {
  const sent = hub(['admin', 'member'], accepted)
  const { email } = await open()
  fireEvent.change(email, { target: { value: 'sem-arroba' } })
  send()
  expect(await screen.findByText('Escreva um e-mail.')).toBeTruthy()
  expect(email.getAttribute('aria-invalid')).toBe('true')
  expect(sent).toEqual([])
})

test('USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: a frase fica no campo do e-mail', async () => {
  hub(['admin', 'member'], () => refused('USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION', 400))
  const { email } = await open()
  fireEvent.change(email, { target: { value: 'davi@example.test' } })
  send()
  expect(await screen.findByText('Essa pessoa já está na empresa.')).toBeTruthy()
  expect(email.getAttribute('aria-invalid')).toBe('true')
})

test('YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE: a frase fica no campo do papel', async () => {
  hub(['admin', 'member'], () => refused('YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE', 403))
  const { email, role } = await open()
  fireEvent.change(email, { target: { value: 'davi@example.test' } })
  send()
  expect(await screen.findByText('Você não pode convidar com esse papel.')).toBeTruthy()
  expect(role.getAttribute('aria-invalid')).toBe('true')
  expect(email.getAttribute('aria-invalid')).toBeNull()
  const sentence = screen.getByRole('alert')
  expect(sentence.textContent).toBe('Você não pode convidar com esse papel.')
  expect(role.getAttribute('aria-describedby')).toBe(sentence.id)
  expect(sentence.id).not.toBe('')
})

test('INVITATION_LIMIT_REACHED: a frase fica no formulário', async () => {
  hub(['admin', 'member'], () => refused('INVITATION_LIMIT_REACHED', 403))
  const { email } = await open()
  fireEvent.change(email, { target: { value: 'davi@example.test' } })
  send()
  expect((await screen.findByRole('alert')).textContent).toBe(
    'A empresa já tem 100 convites pendentes. Espere aceitarem.',
  )
})

test('429 do ritmo por endereço: "Muitos convites seguidos."', async () => {
  hub(['admin', 'member'], () => new HttpResponse(null, { status: 429 }))
  const { email } = await open()
  fireEvent.change(email, { target: { value: 'davi@example.test' } })
  send()
  expect((await screen.findByRole('alert')).textContent).toContain('Muitos convites seguidos.')
})

test('200: a lista de convites pendentes mostra o convite sem recarregar a página', async () => {
  const listed: LibraryRow[] = []
  hub(
    ['admin', 'member'],
    () => {
      listed.push({
        id: 'i'.repeat(32),
        email: 'davi@example.test',
        role: 'member',
        state: 'PENDING',
      })
      return accepted()
    },
    listed,
  )
  const { email } = await open()
  await screen.findByRole('heading', { name: /^Convites pendentes$/ })
  expect(screen.getByText('Nenhum convite pendente.')).toBeTruthy()
  fireEvent.change(email, { target: { value: 'davi@example.test' } })
  send()
  await screen.findByRole('status')
  expect(await screen.findByText('davi@example.test', { selector: 'span' })).toBeTruthy()
  expect(screen.queryByText('Nenhum convite pendente.')).toBeNull()
})
