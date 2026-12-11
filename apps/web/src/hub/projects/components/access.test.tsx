import { FAILURES } from '@conexus/hub-api'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, PEDIDOS, projectsRead, refusal } from '../../../platform/test-hub.tsx'
import {
  accessRead,
  accessView,
  CARLA,
  changedRole,
  invitedToApp,
  pickOption,
} from '../../../platform/test-hub-access.tsx'

const server = hubServer()
const ACCESS = `/api/companies/${COMPANY.id}/projects/${PEDIDOS.id}/access`
const ADDRESS = `/${COMPANY.nickname}/projects/${PEDIDOS.addressName}/access`

type Write = { method: string; url: string; key?: string | null; body?: unknown }

/** The Hub with Pedidos and its list in `view`; every write is recorded and answered by `answers`. */
function hub(
  view: { list: ReturnType<typeof accessView> },
  answers: { invite?: () => Response; change?: () => Response; revoke?: () => Response } = {},
) {
  const writes: Write[] = []
  server.use(
    ...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: true }),
    accessRead(view),
    http.post(`*${ACCESS}/invitations`, async ({ request }) => {
      writes.push({
        method: 'POST',
        url: 'invitations',
        key: request.headers.get('idempotency-key'),
        body: await request.json(),
      })
      return (answers.invite ?? (() => invitedToApp('dora@example.test', 'vendedor')))()
    }),
    http.put(`*${ACCESS}/:personId`, async ({ request, params }) => {
      writes.push({ method: 'PUT', url: String(params.personId), body: await request.json() })
      return (answers.change ?? (() => changedRole('gerente')))()
    }),
    http.delete(`*${ACCESS}/invitations/:invitationId`, ({ params }) => {
      writes.push({ method: 'DELETE', url: `invitations/${String(params.invitationId)}` })
      return new HttpResponse(null, { status: 204 })
    }),
    http.delete(`*${ACCESS}/:personId`, ({ params }) => {
      writes.push({ method: 'DELETE', url: String(params.personId) })
      return (answers.revoke ?? (() => new HttpResponse(null, { status: 204 })))()
    }),
  )
  return writes
}

async function open() {
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [ADDRESS] }))} />)
  await screen.findByRole('heading', { name: 'Quem usa o app' })
}

/** The form that holds the field: the member's ("Pessoa") or the e-mail's. */
function formOf(field: string) {
  const form = screen.getByLabelText(field).closest('form')
  if (form === null) throw new Error(`"${field}" is in no form`)
  return form
}

function giveBy(field: string) {
  return within(formOf(field)).getByRole('button', { name: 'Dar acesso' })
}

function rows() {
  return within(screen.getByRole('table', { name: 'Quem usa o app' }))
    .getAllByRole('row')
    .slice(1)
}

const DAVI = { ...CARLA, personId: 'person-davi', name: 'Davi Costa', email: 'davi@example.test' }

test('membros e pessoas de fora vêm numa lista só, cada um com o seu papel', async () => {
  hub({ list: accessView({ people: [CARLA, { ...DAVI, role: 'gerente' }], invitations: [] }) })
  await open()
  await screen.findByText('Davi Costa')
  expect(rows().map((row) => row.textContent)).toEqual([
    expect.stringMatching(/^Carla Souza.*Vendedor.*Tirar acesso$/),
    expect.stringMatching(/^Davi Costa.*Gerente.*Tirar acesso$/),
  ])
})

test('pôr um membro: "Pessoa" e "Papel" mandam o PUT, sem e-mail', async () => {
  const writes = hub({ list: accessView({ invitations: [] }) })
  await open()
  await screen.findByLabelText('Pessoa')
  expect(giveBy('Pessoa')).toHaveProperty('disabled', true)
  await pickOption('Pessoa', 'Davi Costa')
  expect(screen.getAllByLabelText('Papel')).toHaveLength(2)
  fireEvent.click(giveBy('Pessoa'))
  await waitFor(() =>
    expect(writes).toEqual([{ method: 'PUT', url: 'person-davi', body: { role: 'vendedor' } }]),
  )
})

test('pôr um membro num app sem papéis: só "Pessoa", e o papel vai nulo', async () => {
  const writes = hub({ list: accessView({ roles: [], people: [], invitations: [] }) })
  await open()
  await pickOption('Pessoa', 'Davi Costa')
  expect(screen.queryByLabelText('Papel')).toBeNull()
  fireEvent.click(giveBy('Pessoa'))
  await waitFor(() =>
    expect(writes).toEqual([{ method: 'PUT', url: 'person-davi', body: { role: null } }]),
  )
})

test('pôr um membro recusado: a frase do código', async () => {
  hub({ list: accessView() }, { change: () => refusal('APP_ROLE_UNKNOWN') })
  await open()
  await pickOption('Pessoa', 'Davi Costa')
  fireEvent.click(giveBy('Pessoa'))
  const { phrase, action } = FAILURES.APP_ROLE_UNKNOWN
  expect(await screen.findByText(`${phrase} ${action}`)).toBeTruthy()
})

test('todos os membros na lista: sobra só o formulário do e-mail', async () => {
  hub({ list: accessView({ mayAddMembers: [] }) })
  await open()
  expect(await screen.findByRole('button', { name: 'Dar acesso' })).toBeTruthy()
  expect(screen.queryByLabelText('Pessoa')).toBeNull()
})

test('quem a migração pôs: "Todos os papéis, como antes", sem aviso de papel; escolher um papel troca', async () => {
  const migrated = { ...CARLA, role: null, everyRole: true, roleDeclared: false }
  const writes = hub({ list: accessView({ people: [migrated], invitations: [] }) })
  await open()
  const field = await screen.findByLabelText('Papel de Carla Souza')
  expect(field.textContent).toBe('Todos os papéis, como antes')
  expect(screen.queryByText('Papel que a versão publicada não tem mais')).toBeNull()
  await pickOption('Papel de Carla Souza', 'Gerente')
  await waitFor(() =>
    expect(writes).toEqual([{ method: 'PUT', url: CARLA.personId, body: { role: 'gerente' } }]),
  )
})

test('quem a migração pôs, num app que deixou de declarar papéis: a mesma frase', async () => {
  const migrated = { ...CARLA, role: null, everyRole: true }
  hub({ list: accessView({ roles: [], people: [migrated], invitations: [] }) })
  await open()
  expect(await screen.findByText('Todos os papéis, como antes')).toBeTruthy()
})

test('quem está no Projeto: a pessoa da lista com o papel e o convite, e o formulário', async () => {
  hub({ list: accessView() })
  await open()
  await screen.findByText('Carla Souza')
  expect(rows().map((row) => row.textContent)).toEqual([
    expect.stringMatching(/^Carla Souzacarla@example\.test · desde 28\/10Vendedor.*Tirar acesso$/),
    expect.stringMatching(
      /^carla2@example\.testconvite pendente · vence 04\/11\/2026.*GerenteCancelar convite$/,
    ),
  ])
  expect(giveBy('Pessoa')).toBeTruthy()
  expect(giveBy('E-mail')).toBeTruthy()
})

test('trocar o papel: o Select manda o PUT e a linha mostra "Salvo"', async () => {
  const view = { list: accessView() }
  const writes = hub(view, {
    change: () => {
      view.list = accessView({ people: [{ ...CARLA, role: 'gerente' }] })
      return changedRole('gerente')
    },
  })
  await open()
  expect(screen.queryByText('Salvo')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
  await pickOption('Papel de Carla Souza', 'Gerente')
  expect(await screen.findByText('Salvo')).toBeTruthy()
  expect(writes).toEqual([{ method: 'PUT', url: CARLA.personId, body: { role: 'gerente' } }])
})

test('a troca recusada mostra a frase do código', async () => {
  hub({ list: accessView() }, { change: () => refusal('APP_ROLE_UNKNOWN') })
  await open()
  await pickOption('Papel de Carla Souza', 'Gerente')
  const phrase = FAILURES.APP_ROLE_UNKNOWN
  expect(await screen.findByText(`${phrase.phrase} ${phrase.action}`)).toBeTruthy()
})

test('tirar acesso: a confirmação diz o que acontece e confirmar manda o DELETE', async () => {
  const writes = hub({ list: accessView() })
  await open()
  fireEvent.click(await screen.findByRole('button', { name: 'Tirar acesso: Carla Souza' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toContain('Tirar o acesso de Carla Souza?')
  expect(dialog.textContent).toContain('O próximo clique no app é recusado.')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Tirar acesso' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(writes).toEqual([{ method: 'DELETE', url: CARLA.personId }])
})

test('tirar acesso de quem o Hub já não encontra fecha a confirmação', async () => {
  hub({ list: accessView() }, { revoke: () => refusal('NOT_FOUND') })
  await open()
  fireEvent.click(await screen.findByRole('button', { name: 'Tirar acesso: Carla Souza' }))
  fireEvent.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Tirar acesso' }),
  )
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
})

test('cancelar o convite pendente manda o DELETE do convite', async () => {
  const writes = hub({ list: accessView() })
  await open()
  fireEvent.click(
    await screen.findByRole('button', { name: 'Cancelar convite para carla2@example.test' }),
  )
  await waitFor(() =>
    expect(writes).toEqual([{ method: 'DELETE', url: `invitations/${'i'.repeat(32)}` }]),
  )
})

test('dar acesso: o e-mail e o papel vão com a chave de tentativa e o aviso diz para quem', async () => {
  const writes = hub({ list: accessView() })
  await open()
  fireEvent.change(await screen.findByLabelText('E-mail'), {
    target: { value: 'dora@example.test' },
  })
  await pickOption('Papel', 'Gerente', within(formOf('E-mail')))
  fireEvent.click(giveBy('E-mail'))
  expect(await screen.findByText('Convite enviado para dora@example.test.')).toBeTruthy()
  expect(writes).toHaveLength(1)
  expect(writes[0]?.body).toEqual({ email: 'dora@example.test', role: 'gerente' })
  expect(writes[0]?.key).toMatch(/\S/)
})

test('o e-mail de quem já é da empresa: a frase não promete papel nenhum', async () => {
  hub({ list: accessView() }, { invite: () => refusal('APP_ACCESS_MEMBER') })
  await open()
  fireEvent.change(await screen.findByLabelText('E-mail'), {
    target: { value: 'ana@example.test' },
  })
  fireEvent.click(giveBy('E-mail'))
  expect(await screen.findByText('Esta pessoa já é da empresa.')).toBeTruthy()
})

for (const code of ['APP_ACCESS_MEMBER', 'APP_ACCESS_EXISTS'] as const) {
  test(`dar acesso recusado ${code}: a frase do código fica no campo do e-mail`, async () => {
    hub({ list: accessView() }, { invite: () => refusal(code) })
    await open()
    fireEvent.change(await screen.findByLabelText('E-mail'), {
      target: { value: 'ana@example.test' },
    })
    fireEvent.click(giveBy('E-mail'))
    expect(await screen.findByText(FAILURES[code].phrase)).toBeTruthy()
  })
}

test('sem versão publicada: a frase e nenhum formulário', async () => {
  hub({ list: accessView({ published: false, roles: [], people: [], invitations: [] }) })
  await open()
  expect(await screen.findByText('Publique o app para dar acesso a alguém.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Dar acesso' })).toBeNull()
})

test('um app sem papéis: o formulário só pede o e-mail e manda o papel nulo', async () => {
  const writes = hub({
    list: accessView({ roles: [], people: [{ ...CARLA, role: null }], invitations: [] }),
  })
  await open()
  fireEvent.change(await screen.findByLabelText('E-mail'), {
    target: { value: 'dora@example.test' },
  })
  expect(screen.queryByLabelText('Papel')).toBeNull()
  fireEvent.click(giveBy('E-mail'))
  await screen.findByText('Convite enviado para dora@example.test.')
  expect(writes[0]?.body).toEqual({ email: 'dora@example.test', role: null })
})

test('o papel que a versão publicada não tem mais: a linha diz e o Select pede outro', async () => {
  hub({ list: accessView({ people: [{ ...CARLA, role: 'caixa', roleDeclared: false }] }) })
  await open()
  expect(await screen.findByText('Papel que a versão publicada não tem mais')).toBeTruthy()
  expect(screen.getByLabelText('Papel de Carla Souza').textContent).toContain('Escolha um papel')
})

test('um segundo convite recusado apaga o aviso do primeiro', async () => {
  let sent = 0
  hub(
    { list: accessView() },
    {
      invite: () =>
        sent++ === 0 ? invitedToApp('dora@example.test', 'vendedor') : refusal('APP_ACCESS_EXISTS'),
    },
  )
  await open()
  const email = await screen.findByLabelText('E-mail')
  fireEvent.change(email, { target: { value: 'dora@example.test' } })
  await pickOption('Papel', 'Gerente', within(formOf('E-mail')))
  fireEvent.click(giveBy('E-mail'))
  await screen.findByText('Convite enviado para dora@example.test.')
  fireEvent.change(email, { target: { value: 'ana@example.test' } })
  fireEvent.click(giveBy('E-mail'))
  expect(await screen.findByText(FAILURES.APP_ACCESS_EXISTS.phrase)).toBeTruthy()
  expect(screen.queryByText('Convite enviado para dora@example.test.')).toBeNull()
})

test('carregando: o Skeleton até a lista chegar; erro: a frase e "Tentar de novo"', async () => {
  const held = Promise.withResolvers<void>()
  let fail = true
  hub({ list: accessView() })
  server.use(
    http.get(`*${ACCESS}`, async () => {
      await held.promise
      if (!fail) return HttpResponse.json(accessView())
      fail = false
      return refusal('DATABASE_UNAVAILABLE')
    }),
  )
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [ADDRESS] }))} />)
  expect(await screen.findByText('Carregando quem usa o app…')).toBeTruthy()
  held.resolve()
  fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
  expect(await screen.findByText('Carla Souza')).toBeTruthy()
})

test('o Projeto que o Hub não encontra: a página de não encontrado', async () => {
  hub({ list: accessView() })
  server.use(http.get(`*${ACCESS}`, () => refusal('NOT_FOUND')))
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [ADDRESS] }))} />)
  expect(await screen.findByRole('heading', { name: FAILURES.NOT_FOUND.phrase })).toBeTruthy()
})
