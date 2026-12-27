import { listProjects } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { ANA, COMPANY } from '../../../platform/fixtures.ts'
import { authRefusal, companyRead, homeHub, hubServer } from '../../../platform/test-hub.tsx'

const server = hubServer()

async function openSignIn() {
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: ['/login'] }))} />)
  return {
    email: await screen.findByLabelText('E-mail'),
    password: screen.getByLabelText('Senha'),
    button: screen.getByRole('button', { name: 'Entrar' }),
  }
}

async function fill(email: string, password: string) {
  const form = await openSignIn()
  fireEvent.change(form.email, { target: { value: email } })
  fireEvent.change(form.password, { target: { value: password } })
  fireEvent.click(form.button)
  return form
}

test('campos vazios: os erros em português, sob cada campo, e nenhum pedido ao Hub', async () => {
  let sent = 0
  server.use(
    http.post('*/api/auth/sign-in/email', () => {
      sent++
      return HttpResponse.json({})
    }),
  )
  const form = await fill('', '')
  expect(await screen.findByText('Escreva um e-mail.')).toBeTruthy()
  expect(screen.getByText('Escreva a senha.')).toBeTruthy()
  expect(form.email.getAttribute('aria-invalid')).toBe('true')
  expect(form.password.getAttribute('aria-invalid')).toBe('true')
  fireEvent.change(form.email, { target: { value: 'ana' } })
  fireEvent.click(form.button)
  expect(await screen.findByText('Escreva um e-mail.')).toBeTruthy()
  expect(sent).toBe(0)
})

test('401 INVALID_EMAIL_OR_PASSWORD: a recusa fica no formulário, sem dizer qual campo errou', async () => {
  server.use(
    http.post('*/api/auth/sign-in/email', () => authRefusal('INVALID_EMAIL_OR_PASSWORD', 401)),
  )
  const form = await fill('ana@example.test', 'senha-errada')
  expect((await screen.findByRole('alert')).textContent).toBe(
    'E-mail ou senha não conferem. Confira o e-mail e a senha.',
  )
  expect(form.email.getAttribute('aria-invalid')).toBeNull()
  expect(form.password.getAttribute('aria-invalid')).toBeNull()
})

test('429 da biblioteca, sem código: a frase das tentativas, com a espera', async () => {
  server.use(http.post('*/api/auth/sign-in/email', () => authRefusal(undefined, 429)))
  await fill('ana@example.test', 'senha-certa-1')
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Muitas tentativas de entrada deste endereço. Espere um minuto e tente de novo.',
  )
})

test('enquanto envia, o botão fica desabilitado com "Entrando…"', async () => {
  const answer = Promise.withResolvers<void>()
  server.use(
    http.post('*/api/auth/sign-in/email', async () => {
      await answer.promise
      return authRefusal('INVALID_EMAIL_OR_PASSWORD', 401)
    }),
  )
  await fill('ana@example.test', 'senha-certa-1')
  const pending = await screen.findByRole('button', { name: 'Entrando…' })
  expect(pending.hasAttribute('disabled')).toBe(true)
  answer.resolve()
  const idle = await screen.findByRole('button', { name: 'Entrar' })
  expect(idle.hasAttribute('disabled')).toBe(false)
})

test('entrar a caminho de outra página leva o foco ao título dela, não ao corpo (#32-4)', async () => {
  const state = { signedIn: false }
  server.use(
    ...homeHub(state),
    ...companyRead({ role: 'member' }),
    http.get(`*/api/companies/${COMPANY.id}/projects`, () =>
      HttpResponse.json(
        listProjects.success.body.parse({
          projects: [],
          next: { kind: 'END' },
          databaseReady: true,
        }),
      ),
    ),
  )
  render(
    <Conexus
      conexus={createConexus(
        createMemoryHistory({
          initialEntries: [`/login?redirect=%2Fcompanies%2F${COMPANY.id}`],
        }),
      )}
    />,
  )
  fireEvent.change(await screen.findByLabelText('E-mail'), { target: { value: ANA.email } })
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'senha-certa-1' } })
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
  const title = await screen.findByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)/ })
  await waitFor(() => expect(document.activeElement).toBe(title))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

test('entrar a caminho da passagem a um app carrega o documento, que o Hub manda ao app', async () => {
  const loaded: string[] = []
  const origin = globalThis.location.origin
  vi.stubGlobal('location', {
    origin,
    get href() {
      return `${origin}/login`
    },
    set href(href: string) {
      loaded.push(href)
    },
  })
  server.use(...homeHub({ signedIn: false }))
  const open = `/apps/open?host=pedidos--empresa-teste&binding=${'b'.repeat(43)}`
  const conexus = createConexus(
    createMemoryHistory({
      initialEntries: [`/login?${new URLSearchParams({ redirect: open })}`],
    }),
  )
  render(<Conexus conexus={conexus} />)
  fireEvent.change(await screen.findByLabelText('E-mail'), { target: { value: ANA.email } })
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'senha-certa-1' } })
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
  await waitFor(() => expect(loaded).toEqual([open]))
  expect(conexus.router.state.location.pathname).toBe('/login')
  expect(screen.queryByText('Este app não existe ou você não tem acesso a ele.')).toBeNull()
})
