import { listTeams } from '@conexus/hub-api'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { COMPANY } from '../../../platform/fixtures.ts'
import { authRefusal, refusal } from '../../../platform/test-hub.tsx'
import { pickOption } from '../../../platform/test-hub-access.tsx'
import { hub, server } from '../test-people.tsx'

// Configurações, Grupos (card of step C, C2.9): every member reads, who manages writes.

const VENDAS = 'v'.repeat(32)
const LOJA = 'l'.repeat(32)
const davi = { personId: 'person-davi', name: 'Davi Costa' }

type Groups = { id: string; name: string; members: (typeof davi)[] }[]

/** The Hub's list of groups, and the library's writes recorded by endpoint and body. */
function groupsHub(role: string, answer: Groups | (() => Response), write?: () => Response) {
  hub({ role, mayInviteAs: role === 'owner' || role === 'admin' ? ['admin', 'member'] : [] })
  const sent: [string, unknown][] = []
  server.use(
    http.get('*/api/companies/:companyId/teams', () =>
      typeof answer === 'function'
        ? answer()
        : HttpResponse.json(listTeams.success.body.parse({ teams: answer })),
    ),
    http.post('*/api/auth/organization/:endpoint', async ({ params, request }) => {
      sent.push([String(params.endpoint), await request.json()])
      return write?.() ?? HttpResponse.json({ id: VENDAS })
    }),
  )
  return sent
}

function open(page: 'teams' | 'people' = 'teams') {
  const path = `/companies/${COMPANY.id}/settings/${page}`
  return render(
    <Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [path] }))} />,
  )
}

const two: Groups = [
  { id: LOJA, name: 'Loja', members: [] },
  { id: VENDAS, name: 'Vendas', members: [davi] },
]

function group(name: string) {
  return within(screen.getByRole('region', { name }))
}

test('quem não administra vê os botões desligados e a frase de quem pode', async () => {
  for (const role of ['member', 'developer']) {
    const sent = groupsHub(role, two)
    const view = open()
    expect(await screen.findByRole('region', { name: 'Vendas' }), role).toBeTruthy()
    expect(group('Vendas').getByText('Davi Costa')).toBeTruthy()
    expect(group('Loja').getByText('Ninguém neste grupo.')).toBeTruthy()
    expect(
      screen.getByText(
        'Só o dono ou um administrador cria, renomeia e apaga grupos, e põe ou tira pessoas.',
      ),
      role,
    ).toBeTruthy()
    for (const name of [
      'Criar grupo',
      'Renomear o grupo Vendas',
      'Apagar o grupo Vendas',
      'Tirar Davi Costa de Vendas',
      'Pôr no grupo Vendas',
      'Pôr no grupo Loja',
    ]) {
      const button = screen.getByRole('button', { name })
      expect(button.hasAttribute('disabled'), `${role} ${name}`).toBe(true)
      fireEvent.click(button)
    }
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(sent, role).toEqual([])
    view.unmount()
  }
})

test('sem nenhum grupo, quem não administra lê quem cria e vê o botão desligado', async () => {
  groupsHub('member', [])
  open()
  expect(await screen.findByText('Nenhum grupo ainda.')).toBeTruthy()
  expect(screen.getByText(/^Só o dono ou um administrador cria/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Criar grupo' }).hasAttribute('disabled')).toBe(true)
})

test('quem administra cria, renomeia, apaga, e tira pessoa pelas rotas da biblioteca', async () => {
  const sent = groupsHub('admin', two)
  open()
  await screen.findByRole('region', { name: 'Vendas' })
  expect(screen.queryByText(/^Só o dono ou um administrador/)).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Criar grupo' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Criar grupo' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Criar grupo' }))
  expect(await dialog.findByText('Escreva um nome.')).toBeTruthy()
  fireEvent.change(dialog.getByLabelText('Nome do grupo'), { target: { value: ' Diretoria ' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Criar grupo' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  fireEvent.click(screen.getByRole('button', { name: 'Renomear o grupo Loja' }))
  const rename = within(await screen.findByRole('dialog', { name: 'Renomear Loja' }))
  fireEvent.change(rename.getByLabelText('Nome do grupo'), { target: { value: 'Lojas' } })
  fireEvent.click(rename.getByRole('button', { name: 'Salvar' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  fireEvent.click(group('Vendas').getByRole('button', { name: 'Tirar Davi Costa de Vendas' }))
  await waitFor(() => expect(sent).toHaveLength(3))

  fireEvent.click(screen.getByRole('button', { name: 'Apagar o grupo Vendas' }))
  const ask = within(await screen.findByRole('alertdialog'))
  fireEvent.click(ask.getByRole('button', { name: 'Apagar grupo' }))
  await waitFor(() => expect(sent).toHaveLength(4))
  const organizationId = COMPANY.id
  expect(sent).toEqual([
    ['create-team', { name: 'Diretoria', organizationId }],
    ['update-team', { teamId: LOJA, data: { name: 'Lojas', organizationId } }],
    ['remove-team-member', { teamId: VENDAS, userId: davi.personId, organizationId }],
    ['remove-team', { teamId: VENDAS, organizationId }],
  ])
})

test('quem administra põe no grupo a pessoa escolhida pelo nome, pela rota da biblioteca', async () => {
  const sent = groupsHub('admin', two)
  open()
  await pickOption('Pessoa para Loja', 'Davi Costa')
  fireEvent.click(group('Loja').getByRole('button', { name: 'Pôr no grupo Loja' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent).toEqual([
    ['add-team-member', { teamId: LOJA, userId: davi.personId, organizationId: COMPANY.id }],
  ])
})

test('a recusa de apagar o grupo pelo qual a pessoa entrou diz o que fazer', async () => {
  groupsHub('admin', two, () => authRefusal('YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_TEAM', 403))
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Apagar o grupo Vendas' }))
  const ask = within(await screen.findByRole('alertdialog'))
  fireEvent.click(ask.getByRole('button', { name: 'Apagar grupo' }))
  expect(await ask.findByText(/Nesta sessão você não pode apagar este grupo\./)).toBeTruthy()
})

test('sem nenhum grupo, quem administra lê para que serve e cria o primeiro', async () => {
  groupsHub('owner', [])
  open()
  expect(
    await screen.findByText(
      'Nenhum grupo ainda. Crie um para dar acesso a várias pessoas de uma vez.',
    ),
  ).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Criar grupo' })).toBeTruthy()
})

test('os grupos que não se leem dizem isso e deixam tentar de novo', async () => {
  groupsHub('owner', () => refusal('DATABASE_UNAVAILABLE'))
  open()
  expect(await screen.findByText('Não deu para ler os grupos. Tente de novo.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
})

test('o convite leva os grupos marcados, e sem marca não manda grupo', async () => {
  const sent = groupsHub('admin', two)
  open('people')
  const email = await screen.findByLabelText('E-mail')
  async function invite(address: string) {
    fireEvent.change(email, { target: { value: address } })
    fireEvent.click(screen.getByRole('button', { name: 'Enviar convite' }))
    await screen.findByText(`Convite enviado para ${address}.`)
  }
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Vendas' }))
  await invite('um@example.test')
  await invite('dois@example.test')
  const base = { role: 'member', organizationId: COMPANY.id }
  expect(sent).toEqual([
    ['invite-member', { ...base, email: 'um@example.test', teamId: [VENDAS] }],
    ['invite-member', { ...base, email: 'dois@example.test' }],
  ])
})
