import { FAILURES } from '@conexus/contracts'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { COMPANY_PATH, companyHub, companyView, openAt } from '../test-hub.tsx'

const server = hubServer()
const GREETING = /^(Bom dia|Boa tarde|Boa noite)/
// The first entry opens by the company's id (#2136).
const WELCOME = `/welcome/${COMPANY.id}`

function ready(fields: Parameters<typeof companyView>[0] = {}) {
  return companyView({ nickname: 'empresa-teste', ...fields })
}

const OPENING: [string, Parameters<typeof companyView>[0], string, string][] = [
  ['sem conta de modelo, o 2', {}, 'model-account', 'Ligue uma conta de modelo'],
  ['com conta e sem equipe, o 3', { accounts: 1 }, 'team', 'Convide sua equipe'],
]

for (const [name, fields, step, title] of OPENING) {
  test(`a entrada abre no passo que falta: ${name}`, async () => {
    server.use(...companyHub(ready(fields)).handlers)
    const router = openAt(WELCOME)
    expect(await screen.findByRole('heading', { name: title })).toBeTruthy()
    expect(router.state.location.pathname).toBe(`${WELCOME}/${step}`)
  })
}

test('com conta e um convite, a entrada está pronta e abre o Início', async () => {
  const invitations = [
    { id: 'i'.repeat(32), email: 'a@example.test', role: 'member', state: 'PENDING' },
  ] as const
  server.use(...companyHub(ready({ accounts: 1, invitations: [...invitations] })).handlers)
  const router = openAt(WELCOME)
  expect(await screen.findByRole('heading', { name: GREETING })).toBeTruthy()
  expect(router.state.location.pathname).toBe(COMPANY_PATH)
})

test('Passo 2: sem conta ligada, "Fazer depois" leva ao Passo 3 de 3', async () => {
  server.use(...companyHub(ready()).handlers)
  openAt(`${WELCOME}/model-account`)
  expect(await screen.findByText('Passo 2 de 3')).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Continuar' })).toBeNull()
  fireEvent.click(await screen.findByRole('link', { name: 'Fazer depois' }))
  expect(await screen.findByRole('heading', { name: 'Convide sua equipe' })).toBeTruthy()
  expect(screen.getByText('Passo 3 de 3')).toBeTruthy()
})

test('Passo 2: com uma conta da empresa já ligada, o botão já diz Continuar', async () => {
  server.use(...companyHub(ready({ accounts: 1 })).handlers)
  openAt(`${WELCOME}/model-account`)
  expect(await screen.findByRole('link', { name: 'Continuar' })).toBeTruthy()
})

test('Passo 3: Voltar leva ao Passo 2, e "Fazer depois" ao Início', async () => {
  server.use(...companyHub(ready()).handlers)
  openAt(`${WELCOME}/team`)
  expect(await screen.findByText('Passo 3 de 3')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Voltar' }).getAttribute('href')).toBe(
    `${WELCOME}/model-account`,
  )
  fireEvent.click(screen.getByRole('link', { name: 'Fazer depois' }))
  expect(await screen.findByRole('heading', { name: GREETING })).toBeTruthy()
})

test('Passo 3, convite: um e-mail inválido é recusado no campo; o convite enviado troca "Fazer depois" por Continuar', async () => {
  const hub = companyHub(ready())
  server.use(...hub.handlers)
  openAt(`${WELCOME}/team`)
  const email = await screen.findByLabelText('E-mail')
  fireEvent.click(screen.getByRole('button', { name: 'Enviar convite' }))
  expect(await screen.findByText('Escreva um e-mail.')).toBeTruthy()
  expect(hub.invited).toHaveLength(0)
  fireEvent.change(email, { target: { value: 'davi@example.test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Enviar convite' }))
  expect((await screen.findByRole('status')).textContent).toBe(
    'Convite enviado para davi@example.test.',
  )
  expect(hub.invited).toEqual([{ email: 'davi@example.test', role: 'member' }])
  fireEvent.click(await screen.findByRole('link', { name: 'Continuar' }))
  expect(await screen.findByRole('heading', { name: GREETING })).toBeTruthy()
})

test('Passo 3, recusa da biblioteca: USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION fica no campo do e-mail', async () => {
  server.use(
    http.post('*/api/auth/organization/invite-member', () =>
      HttpResponse.json(
        { code: 'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION', message: 'x' },
        { status: 400 },
      ),
    ),
    ...companyHub(ready()).handlers,
  )
  openAt(`${WELCOME}/team`)
  fireEvent.change(await screen.findByLabelText('E-mail'), {
    target: { value: 'davi@example.test' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Enviar convite' }))
  expect((await screen.findByText('Essa pessoa já está na empresa.')).getAttribute('role')).toBe(
    'alert',
  )
  await waitFor(() =>
    expect(screen.getByLabelText('E-mail').getAttribute('aria-invalid')).toBe('true'),
  )
  expect(screen.getByRole('link', { name: 'Fazer depois' })).toBeTruthy()
})

test('Passo 3 com a leitura das pessoas falhando: só a página de falha, sem a moldura do passo', async () => {
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/members`, () => refusal('DATABASE_UNAVAILABLE')),
    ...companyHub(ready({ accounts: 1 })).handlers,
  )
  openAt(`${WELCOME}/team`)
  expect(
    await screen.findByText(FAILURES.DATABASE_UNAVAILABLE.phrase, { exact: false }),
  ).toBeTruthy()
  expect(screen.getAllByRole('main')).toHaveLength(1)
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(screen.queryByText('Passo 3 de 3')).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Convide sua equipe' })).toBeNull()
})

test('Passo 1 com a barra no fim do endereço: a empresa sem apelido fica no Passo 1', async () => {
  server.use(...companyHub(companyView()).handlers)
  const router = openAt(`${WELCOME}/company/`)
  expect(await screen.findByRole('heading', { name: 'Sua empresa' })).toBeTruthy()
  expect(router.state.location.pathname).toMatch(new RegExp(`^${WELCOME}/company/?$`))
})

for (const role of ['admin', 'member'] as const) {
  for (const step of ['model-account', 'team']) {
    test(`${role} em welcome/${step} cai no Início`, async () => {
      server.use(...companyHub(ready({ role })).handlers)
      const router = openAt(`${WELCOME}/${step}`)
      expect(await screen.findByRole('heading', { name: GREETING })).toBeTruthy()
      expect(router.state.location.pathname).toBe(COMPANY_PATH)
    })
  }
}
