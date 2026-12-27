import type { InvitationView } from '@conexus/contracts'
import { FAILURES, getInvitation, listProjects } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { afterEach, expect, test } from 'vitest'
import type { z } from 'zod'
import { Conexus, createConexus } from '../../../main.tsx'
import { COMPANY } from '../../../platform/fixtures.ts'
import { companyRead, hubServer, refusal, sessionRead } from '../../../platform/test-hub.tsx'

const DAVI = { id: 'person-davi', name: 'Davi Costa', email: 'davi@example.test' }
const ID = 'i'.repeat(32)
const ENTRY = `/invitations/${ID}`
const DETAILS = {
  company: COMPANY,
  role: 'admin',
  inviterName: 'Ana Lima',
  firstOwner: false,
  expiresAt: '2026-10-20T12:00:00.000Z',
} as const

function library(code: string, status: number) {
  return HttpResponse.json({ code, message: code }, { status })
}
const server = hubServer()

function hub(initial: z.input<typeof InvitationView>) {
  const state = { invitation: initial }
  server.use(
    sessionRead(() => undefined),
    http.get(`*/api/invitations/${ID}`, () =>
      HttpResponse.json(getInvitation.success.body.parse(state)),
    ),
    ...companyRead({ role: 'admin', members: [] }),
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
  return state
}
function open() {
  const conexus = createConexus(createMemoryHistory({ initialEntries: [ENTRY] }))
  render(<Conexus conexus={conexus} />)
  return conexus.router
}

for (const [state, text, askAgain] of [
  ['EXPIRED', 'Este convite venceu.', true],
  ['ACCEPTED', 'Este convite já foi usado.', false],
  ['DECLINED', 'Este convite foi recusado.', true],
  ['CANCELED', 'Este convite foi cancelado.', true],
] as const) {
  test(`closed ${state} discloses no company or form`, async () => {
    hub({ kind: 'CLOSED', state })
    open()
    expect(await screen.findByRole('heading', { name: text })).toBeTruthy()
    expect(screen.queryByText(/Empresa Teste/)).toBeNull()
    expect(screen.queryByRole('button', { name: /convite|senha/ })).toBeNull()
    expect(screen.getByRole('link', { name: 'Voltar para entrar' })).toBeTruthy()
    expect(!!screen.queryByText('Peça um novo a quem convidou você.')).toBe(askAgain)
  })
}

test('o convite diz até quando vale, na hora de quem lê', async () => {
  hub({ kind: 'NEW', email: DAVI.email, ...DETAILS, expiresAt: '2026-10-17T12:00:00.000Z' })
  open()
  expect(await screen.findByText('Válido até 17/10/2026, 09:00.')).toBeTruthy()
})

test('o primeiro dono de um cliente lê a frase de P5: Conexus o convida para ser o primeiro dono', async () => {
  const firstOwner = {
    ...DETAILS,
    role: 'owner',
    inviterName: 'Conexus',
    firstOwner: true,
  } as const
  hub({ kind: 'NEW', email: DAVI.email, ...firstOwner })
  open()
  expect(
    await screen.findByRole('heading', {
      name: 'Conexus convidou você para ser o primeiro dono de Empresa Teste.',
    }),
  ).toBeTruthy()
})

test('another session sees only its address and can sign out to read the invitation', async () => {
  const state = hub({ kind: 'OTHER', signedInAs: DAVI.email })
  server.use(
    http.post('*/api/auth/sign-out', () => {
      state.invitation = { kind: 'NEW', email: DAVI.email, ...DETAILS }
      return HttpResponse.json({ success: true })
    }),
  )
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Sair e abrir o convite' }))
  expect(await screen.findByLabelText('Nome')).toBeTruthy()
})

test('password confirmation waits for blur and success remains while session and invitation refresh', async () => {
  const state = hub({ kind: 'NEW', email: DAVI.email, ...DETAILS })
  const sent: unknown[] = []
  const refreshing = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  server.use(
    http.get('*/api/auth/get-session', async () => {
      if (state.invitation.kind !== 'INVITED') return HttpResponse.json(null)
      refreshing.resolve()
      await release.promise
      return HttpResponse.json({
        session: { id: 'session-1', userId: DAVI.id, token: 'token-1' },
        user: { ...DAVI, emailVerified: true },
      })
    }),
    http.post('*/api/auth/invitation/password', async ({ request }) => {
      sent.push(await request.json())
      state.invitation = { kind: 'INVITED', ...DETAILS }
      return HttpResponse.json(null)
    }),
  )
  const router = open()
  fireEvent.change(await screen.findByLabelText('Nome'), { target: { value: DAVI.name } })
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'senha-nova-1' } })
  fireEvent.change(screen.getByLabelText('Confirmar senha'), { target: { value: 'diferente' } })
  expect(screen.queryByText('As senhas não são iguais.')).toBeNull()
  fireEvent.blur(screen.getByLabelText('Confirmar senha'))
  expect(await screen.findByText('As senhas não são iguais.')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Confirmar senha'), { target: { value: 'senha-nova-1' } })
  fireEvent.blur(screen.getByLabelText('Confirmar senha'))
  fireEvent.click(screen.getByRole('button', { name: 'Criar senha' }))
  try {
    await refreshing.promise
    expect(screen.getByRole('status').textContent).toBe('Senha criada. Você já entrou.')
    expect(screen.queryByLabelText('Nome')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Recusar convite' })).toBeNull()
  } finally {
    release.resolve()
  }
  expect(await screen.findByRole('button', { name: 'Aceitar convite' })).toBeTruthy()
  expect(screen.getByRole('status').textContent).toBe('Senha criada. Você já entrou.')
  expect(sent).toEqual([{ invitationId: ID, name: DAVI.name, password: 'senha-nova-1' }])
  expect(screen.queryByRole('alert')).toBeNull()
  const next = 'n'.repeat(32)
  server.use(
    http.get(`*/api/invitations/${next}`, () =>
      HttpResponse.json({ invitation: state.invitation }),
    ),
  )
  await router.navigate({ href: `/invitations/${next}` })
  expect(screen.queryByText('Senha criada. Você já entrou.')).toBeNull()
  expect(screen.getByRole('button', { name: 'Aceitar convite' })).toBeTruthy()
})

test('password refusal preserves entered fields', async () => {
  hub({ kind: 'NEW', email: DAVI.email, ...DETAILS })
  server.use(http.post('*/api/auth/invitation/password', () => library('INVITATION_CLOSED', 422)))
  open()
  fireEvent.change(await screen.findByLabelText('Nome'), { target: { value: DAVI.name } })
  for (const label of ['Senha', 'Confirmar senha'])
    fireEvent.change(screen.getByLabelText(label), { target: { value: 'senha-nova-1' } })
  fireEvent.click(screen.getByRole('button', { name: 'Criar senha' }))
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.getByRole('textbox', { name: 'Nome' })).toHaveProperty('value', DAVI.name)
})

test('existing password offers sign-in with the invited address and return path', async () => {
  hub({ kind: 'HAS_PASSWORD', email: DAVI.email, ...DETAILS })
  const router = open()
  fireEvent.click(await screen.findByRole('link', { name: 'Entrar' }))
  expect(await screen.findByLabelText('E-mail')).toHaveProperty('value', DAVI.email)
  expect(router.state.location.search).toEqual({ redirect: ENTRY })
})

test('declination is public, names the link and stays on the closed link', async () => {
  const state = hub({ kind: 'NEW', email: DAVI.email, ...DETAILS })
  const sent: unknown[] = []
  server.use(
    http.post('*/api/auth/invitation/decline', async ({ request }) => {
      sent.push(await request.json())
      state.invitation = { kind: 'CLOSED', state: 'DECLINED' }
      return new HttpResponse(null, { status: 204 })
    }),
  )
  const router = open()
  fireEvent.click(await screen.findByRole('button', { name: 'Recusar convite' }))
  expect(await screen.findByRole('heading', { name: 'Este convite foi recusado.' })).toBeTruthy()
  expect(sent).toEqual([{ invitationId: ID }])
  expect(router.state.location.pathname).toBe(ENTRY)
})

test('acceptance is explicit and the library takes it before opening the company', async () => {
  hub({ kind: 'INVITED', ...DETAILS })
  const sent: unknown[] = []
  server.use(
    sessionRead(() => DAVI),
    http.post('*/api/auth/organization/accept-invitation', async ({ request }) => {
      sent.push(await request.json())
      return HttpResponse.json({ invitation: { organizationId: COMPANY.id }, member: {} })
    }),
  )
  const router = open()
  fireEvent.click(await screen.findByRole('button', { name: 'Aceitar convite' }))
  await waitFor(() => expect(router.state.location.pathname).toBe(`/${COMPANY.nickname}`))
  await waitFor(() => expect(router.state.status).toBe('idle'))
  expect(sent).toEqual([{ invitationId: ID }])
})

afterEach(() => localStorage.clear())

test('o membro convidado aceita e cai no Início, sem passos nem cartão; a empresa vira a última (critério 23)', async () => {
  hub({ kind: 'INVITED', ...DETAILS, role: 'member' })
  server.use(
    sessionRead(() => DAVI),
    ...companyRead({ role: 'member', members: [] }),
    http.post('*/api/auth/organization/accept-invitation', () =>
      HttpResponse.json({ invitation: { organizationId: COMPANY.id }, member: {} }),
    ),
  )
  const router = open()
  fireEvent.click(await screen.findByRole('button', { name: 'Aceitar convite' }))
  expect(
    await screen.findByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)/ }),
  ).toBeTruthy()
  expect(router.state.location.pathname).toBe(`/${COMPANY.nickname}`)
  expect(screen.queryByText(/Passo \d de 3/)).toBeNull()
  expect(screen.queryByText('Termine de preparar a empresa')).toBeNull()
  expect(localStorage.getItem(`conexus-remembered:${DAVI.id}:companies`)).toBe(COMPANY.id)
})

test('acceptance refusal preserves its actions and shows the company-capacity failure', async () => {
  hub({ kind: 'INVITED', ...DETAILS })
  server.use(
    http.post('*/api/auth/organization/accept-invitation', () =>
      library('ORGANIZATION_MEMBERSHIP_LIMIT_REACHED', 403),
    ),
  )
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Aceitar convite' }))
  expect((await screen.findByRole('alert')).textContent).toBe(
    'A empresa já tem 100 pessoas. Fale com quem convidou você.',
  )
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Aceitar convite' }).hasAttribute('disabled')).toBe(
      false,
    ),
  )
})

test('unknown and malformed links show the common not-found page without invitation actions', async () => {
  hub({ kind: 'NEW', email: DAVI.email, ...DETAILS })
  server.use(http.get(`*/api/invitations/${ID}`, () => refusal('NOT_FOUND')))
  const conexus = createConexus(createMemoryHistory({ initialEntries: [ENTRY] }))
  render(<Conexus conexus={conexus} />)
  expect(await screen.findByRole('heading', { name: FAILURES.NOT_FOUND.phrase })).toBeTruthy()
  await conexus.router.navigate({ href: '/invitations/short' })
  expect(await screen.findByRole('heading', { name: FAILURES.NOT_FOUND.phrase })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Criar senha' })).toBeNull()
})

test('acceptance does not flash the joined invitation while the company is still loading', async () => {
  const state = hub({ kind: 'INVITED', ...DETAILS })
  let accepted = false
  let release: () => void = () => undefined
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  server.use(
    sessionRead(() => DAVI),
    http.post('*/api/auth/organization/accept-invitation', () => {
      accepted = true
      state.invitation = { kind: 'JOINED', company: COMPANY }
      return HttpResponse.json({ invitation: { organizationId: COMPANY.id }, member: {} })
    }),
    http.get(`*/api/companies/${COMPANY.id}/projects`, async () => {
      await held
      return HttpResponse.json(
        listProjects.success.body.parse({
          projects: [],
          next: { kind: 'END' },
          databaseReady: false,
        }),
      )
    }),
  )
  open()
  const button = await screen.findByRole('button', { name: 'Aceitar convite' })
  let flashed = false
  const watch = new MutationObserver(() => {
    flashed ||= document.body.textContent?.includes('Você já faz parte') === true
  })
  watch.observe(document.body, { childList: true, subtree: true, characterData: true })
  try {
    fireEvent.click(button)
    await waitFor(() => expect(accepted).toBe(true))
    expect(screen.getByRole('button', { name: 'Aceitando…' })).toBeTruthy()
    release()
    expect(
      await screen.findByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)/ }),
    ).toBeTruthy()
    expect(flashed).toBe(false)
  } finally {
    release()
    watch.disconnect()
  }
})

test('a current member opens the joined company without accepting again', async () => {
  hub({ kind: 'JOINED', company: COMPANY })
  open()
  expect(await screen.findByRole('link', { name: 'Abrir empresa' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Aceitar convite' })).toBeNull()
})
