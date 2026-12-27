import { FAILURES } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { authRefusal, hubServer } from '../../../platform/test-hub.tsx'

const server = hubServer()

function open(path: string) {
  const conexus = createConexus(createMemoryHistory({ initialEntries: [path] }))
  render(<Conexus conexus={conexus} />)
  return conexus.router
}

/** A link that cannot be used says so as a title and how to get another, announced together. */
async function expectDeadLink() {
  const alert = await screen.findByRole('alert')
  const title = within(alert).getByRole('heading', { name: 'Este link já foi usado ou venceu.' })
  expect(title).toBeTruthy()
  expect(within(alert).getByText('Peça um link novo.')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Pedir outro link' })).toBeTruthy()
}

async function choose(password: string, confirmation = password) {
  const field = await screen.findByLabelText('Senha')
  fireEvent.change(field, { target: { value: password } })
  fireEvent.change(screen.getByLabelText('Repita a senha'), { target: { value: confirmation } })
  fireEvent.click(screen.getByRole('button', { name: 'Criar a senha' }))
  return field
}

test('o token vem do fragmento do link; 200 leva a /login com "Senha criada. Entre com ela."', async () => {
  const sent: unknown[] = []
  server.use(
    http.post('*/api/auth/reset-password', async ({ request }) => {
      sent.push(await request.json())
      return HttpResponse.json({ status: true })
    }),
  )
  const router = open('/set-password#token=tok-123')
  expect(await screen.findByRole('heading', { name: 'Criar sua senha' })).toBeTruthy()
  await choose('senha-nova-1')
  expect(await screen.findByRole('heading', { name: 'Entrar no Conexus' })).toBeTruthy()
  expect(screen.getByRole('status').textContent).toBe('Senha criada. Entre com ela.')
  expect(router.state.location.pathname).toBe('/login')
  expect(sent).toEqual([{ token: 'tok-123', newPassword: 'senha-nova-1' }])
})

test('um token na consulta, e não no fragmento, não vale: só a frase do link, sem campo', async () => {
  open('/set-password?token=tok-123')
  await expectDeadLink()
  expect(screen.queryByRole('heading', { name: 'Criar sua senha' })).toBeNull()
  expect(screen.queryByLabelText('Senha')).toBeNull()
})

for (const password of ['curta', '']) {
  test(`senha curta ("${password}"): o formulário diz no campo, antes de enviar ao Hub`, async () => {
    let sent = 0
    server.use(
      http.post('*/api/auth/reset-password', () => {
        sent++
        return HttpResponse.json({ status: true })
      }),
    )
    open('/set-password#token=tok-123')
    const field = await choose(password)
    expect(await screen.findByText('A senha precisa de 8 caracteres ou mais.')).toBeTruthy()
    expect(field.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByRole('alert').id).toBe(field.getAttribute('aria-describedby'))
    expect(sent).toBe(0)
  })
}

test('400 INVALID_TOKEN: "Este link já foi usado ou venceu."', async () => {
  server.use(http.post('*/api/auth/reset-password', () => authRefusal('INVALID_TOKEN', 400)))
  const router = open('/set-password#token=tok-usado')
  await choose('senha-nova-1')
  await expectDeadLink()
  expect(router.state.location.pathname).toBe('/set-password')
})

test('vindo de um convite, 200 leva a /login com o convite de volta (W16)', async () => {
  server.use(http.post('*/api/auth/reset-password', () => HttpResponse.json({ status: true })))
  const router = open('/set-password?redirect=%2Finvitations%2Fabc#token=tok-123')
  await choose('senha-nova-1')
  expect(await screen.findByRole('heading', { name: 'Entrar no Conexus' })).toBeTruthy()
  expect(router.state.location.href).toBe(
    '/login?reason=password-set&redirect=%2Finvitations%2Fabc',
  )
})

test('password saved before slow navigation never renders an invalid-link alert', async () => {
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  server.use(
    http.post('*/api/auth/reset-password', () => HttpResponse.json({ status: true })),
    http.get('*/api/invitations/:id', async () => {
      entered.resolve()
      await release.promise
      return HttpResponse.json({ invitation: { kind: 'CLOSED', state: 'EXPIRED' } })
    }),
  )
  const back = `/invitations/${'i'.repeat(32)}`
  open(`/set-password?redirect=${encodeURIComponent(back)}#token=tok-123`)
  await screen.findByLabelText('Senha')
  let flashed = false
  const watch = new MutationObserver(() => {
    flashed ||= document.querySelector('[role="alert"]') !== null
  })
  watch.observe(document.body, { childList: true, subtree: true, characterData: true })
  try {
    await choose('senha-nova-1')
    await entered.promise
    expect(screen.queryByRole('alert')).toBeNull()
    release.resolve()
    expect(await screen.findByRole('heading', { name: 'Entrar no Conexus' })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('Senha criada. Entre com ela.')
    expect(flashed).toBe(false)
  } finally {
    release.resolve()
    watch.disconnect()
  }
})

for (const hostile of [
  '//evil.example.test/',
  'https://evil.example.test/',
  '/\\evil.example.test',
]) {
  test(`um endereço de volta fora do Hub (${hostile}) é ignorado: 200 leva a /login sem ele`, async () => {
    server.use(http.post('*/api/auth/reset-password', () => HttpResponse.json({ status: true })))
    const router = open(`/set-password?redirect=${encodeURIComponent(hostile)}#token=tok-123`)
    await choose('senha-nova-1')
    expect(await screen.findByRole('heading', { name: 'Entrar no Conexus' })).toBeTruthy()
    expect(router.state.location.search).toEqual({ reason: 'password-set' })
  })
}

test('um link de recuperação diz "Criar senha nova" e 200 leva a /login com "Senha trocada."', async () => {
  server.use(http.post('*/api/auth/reset-password', () => HttpResponse.json({ status: true })))
  const router = open('/set-password#token=tok-123&kind=recovery')
  expect(await screen.findByRole('heading', { name: 'Criar senha nova' })).toBeTruthy()
  await choose('senha-nova-1')
  expect(await screen.findByRole('heading', { name: 'Entrar no Conexus' })).toBeTruthy()
  expect(screen.getByRole('status').textContent).toBe('Senha trocada. Entre com a nova senha.')
  expect(router.state.location.search).toEqual({ reason: 'password-changed' })
})

test('a confirmação diferente da senha é recusada no campo, antes de enviar ao Hub', async () => {
  let sent = 0
  server.use(
    http.post('*/api/auth/reset-password', () => {
      sent++
      return HttpResponse.json({ status: true })
    }),
  )
  open('/set-password#token=tok-123&kind=recovery')
  await choose('senha-nova-1', 'senha-nova-2')
  const field = await screen.findByLabelText('Repita a senha')
  expect(await screen.findByText('As senhas não são iguais.')).toBeTruthy()
  expect(field.getAttribute('aria-invalid')).toBe('true')
  expect(sent).toBe(0)
})

test('400 INVALID_TOKEN oferece "Pedir outro link", que leva a /forgot-password', async () => {
  server.use(http.post('*/api/auth/reset-password', () => authRefusal('INVALID_TOKEN', 400)))
  const router = open('/set-password#token=tok-usado&kind=recovery')
  await choose('senha-nova-1')
  const ask = await screen.findByRole('link', { name: 'Pedir outro link' })
  // The link is dead: the fields and the button that would use it are gone.
  expect(screen.queryByLabelText('Senha')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Criar a senha' })).toBeNull()
  fireEvent.click(ask)
  expect(await screen.findByRole('heading', { name: 'Esqueci minha senha' })).toBeTruthy()
  expect(router.state.location.pathname).toBe('/forgot-password')
})

test('um link sem token também oferece "Pedir outro link"', async () => {
  open('/set-password?token=tok-123')
  expect(await screen.findByRole('link', { name: 'Pedir outro link' })).toBeTruthy()
})

const PASSWORD_REFUSALS = [
  [
    'PASSWORD_COMPROMISED',
    authRefusal('PASSWORD_COMPROMISED', 400),
    'Esta senha apareceu em vazamentos de dados. Escolha outra senha.',
  ],
  [
    'sem código, o 500 do serviço de senhas',
    authRefusal(undefined, 500),
    `${FAILURES.INTERNAL_UNEXPECTED.phrase} ${FAILURES.INTERNAL_UNEXPECTED.action}`,
  ],
] as const
for (const [name, answer, text] of PASSWORD_REFUSALS) {
  test(`${name}: a frase fica no formulário, o link continua e o campo mantém o que foi escrito`, async () => {
    server.use(http.post('*/api/auth/reset-password', () => answer.clone()))
    const router = open('/set-password#token=tok-123&kind=recovery')
    const field = await choose('123456789')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(text)
    expect(screen.queryByRole('link', { name: 'Pedir outro link' })).toBeNull()
    expect(router.state.location.pathname).toBe('/set-password')
    expect(field).toHaveProperty('value', '123456789')
  })
}

test('o olho fica dentro de cada campo de senha e mostra o que foi escrito', async () => {
  open('/set-password#token=tok-123')
  const field = await screen.findByLabelText('Senha')
  const [first] = screen.getAllByRole('button', { name: 'Mostrar senha' })
  expect(screen.getByRole('button', { name: 'Mostrar confirmação de senha' })).toBeTruthy()
  expect(field.getAttribute('type')).toBe('password')
  if (!first) throw new Error('the password field has no eye')
  fireEvent.click(first)
  expect(field.getAttribute('type')).toBe('text')
  expect(screen.getByRole('button', { name: 'Ocultar senha' }).getAttribute('aria-pressed')).toBe(
    'true',
  )
  expect(screen.getByLabelText('Repita a senha').getAttribute('type')).toBe('password')
})
