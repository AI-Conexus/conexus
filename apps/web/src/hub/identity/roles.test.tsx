import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../platform/fixtures.ts'
import { libraryRefusal } from '../../platform/test-hub.tsx'
import { ATENDENTE, customRole, FIXED, hub, open, server } from './test-roles.tsx'

const LIST_ROLES = '*/api/auth/organization/list-roles'
const CREATE_ROLE = '*/api/auth/organization/create-role'
const UPDATE_ROLE = '*/api/auth/organization/update-role'
const DELETE_ROLE = '*/api/auth/organization/delete-role'

test('a lista: os quatro papéis de hoje dizem o que usam, e a empresa ainda não criou papéis', async () => {
  hub({ as: 'owner' })
  open()
  expect(await screen.findByRole('heading', { name: 'Papéis da empresa' })).toBeTruthy()
  const rows = screen.getAllByRole('link').filter((link) => link.textContent?.includes('pessoa'))
  expect(rows.map((row) => row.textContent)).toEqual([
    'DonoUsa tudo de todos os conectores1 pessoa',
    'AdministradorUsa tudo de todos os conectores0 pessoas',
    'DesenvolvedorLê tudo de todos os conectores0 pessoas',
    'MembroLê tudo de todos os conectores1 pessoa',
  ])
  expect(screen.getByText('Sua empresa ainda não criou papéis.')).toBeTruthy()
})

test('criar um papel: o dono cria "Atendente", marca Vendas, deixa só Pedidos, salva, e a linha diz "Sankhya: 1 operação de Vendas" (critério 13)', async () => {
  const { roles } = hub({ as: 'owner' })
  const bodies: unknown[] = []
  server.use(
    http.post(CREATE_ROLE, async ({ request }) => {
      const body = Object(await request.json())
      bodies.push(body)
      roles.push(
        customRole(body.additionalFields.label, 'atendente', body.permission.connector_sankhya),
      )
      return HttpResponse.json({ success: true })
    }),
  )
  open()
  fireEvent.click(await screen.findByRole('link', { name: /Novo papel/ }))
  fireEvent.change(await screen.findByLabelText('Nome do papel'), {
    target: { value: 'Atendente' },
  })
  const sankhya = within(screen.getByRole('region', { name: 'Sankhya' }))
  expect(
    sankhya.getAllByRole('checkbox').every((box) => box.getAttribute('aria-checked') === 'false'),
  ).toBe(true)
  fireEvent.click(sankhya.getByRole('checkbox', { name: /Vendas/ }))
  fireEvent.click(sankhya.getByRole('button', { name: 'Detalhe de Vendas' }))
  fireEvent.click(sankhya.getByRole('checkbox', { name: /Lançar pedido/ }))
  fireEvent.click(sankhya.getByRole('checkbox', { name: /Cancelar pedido/ }))
  expect(sankhya.getByText('lê')).toBeTruthy()
  expect(sankhya.getByRole('checkbox', { name: /Pedidos/ }).getAttribute('aria-checked')).toBe(
    'true',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Criar papel' }))
  expect(await screen.findByText('Sankhya: 1 operação de Vendas')).toBeTruthy()
  expect(bodies).toEqual([
    {
      organizationId: COMPANY.id,
      role: 'Atendente',
      permission: { connector_sankhya: ['pedidos'] },
      additionalFields: { label: 'Atendente' },
    },
  ])
  expect(screen.queryByText('Sua empresa ainda não criou papéis.')).toBeNull()
})

test('a resposta de criar o papel se perde: o aviso não confirma, e tocar de novo mostra o nome tomado no campo', async () => {
  hub({ as: 'owner' })
  let calls = 0
  server.use(
    http.post(CREATE_ROLE, () => {
      calls += 1
      return calls === 1 ? HttpResponse.error() : libraryRefusal('ROLE_NAME_IS_ALREADY_TAKEN')
    }),
  )
  open('/settings/roles?new=true')
  fireEvent.change(await screen.findByLabelText('Nome do papel'), {
    target: { value: 'Atendente' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Criar papel' }))
  expect(
    await screen.findByText('Não confirmamos a gravação. Veja a lista de papéis.'),
  ).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Criar papel' }))
  expect(await screen.findByText(/A empresa já tem um papel com esse nome/)).toBeTruthy()
  expect(calls).toBe(2)
})

test('o nome tomado fica no campo, com o que foi marcado', async () => {
  hub({ as: 'owner' })
  server.use(http.post(CREATE_ROLE, () => libraryRefusal('ROLE_NAME_IS_ALREADY_TAKEN')))
  open('/settings/roles?new=true')
  fireEvent.change(await screen.findByLabelText('Nome do papel'), { target: { value: 'Membro' } })
  const sankhya = within(screen.getByRole('region', { name: 'Sankhya' }))
  fireEvent.click(sankhya.getByRole('checkbox', { name: /Financeiro/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Criar papel' }))
  expect(await screen.findByText(/A empresa já tem um papel com esse nome/)).toBeTruthy()
  expect(sankhya.getByRole('checkbox', { name: /Financeiro/ }).getAttribute('aria-checked')).toBe(
    'true',
  )
})

test('mudar o Membro: desmarca Financeiro e a Porta de leitura e salva só os conectores', async () => {
  const { written } = hub({ as: 'owner' })
  open('/settings/roles?role=member')
  const sankhya = within(await screen.findByRole('region', { name: 'Sankhya' }))
  fireEvent.click(sankhya.getByRole('checkbox', { name: /Financeiro/ }))
  fireEvent.click(sankhya.getByRole('checkbox', { name: /Porta de leitura/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await waitFor(() =>
    expect(written.map((one) => one.body)).toEqual([
      {
        organizationId: COMPANY.id,
        roleName: 'member',
        data: { permission: { connector_sankhya: ['pedidos'] } },
      },
    ]),
  )
})

test('Dono e Administrador abrem só para ler', async () => {
  hub({ as: 'owner' })
  open('/settings/roles?role=owner')
  expect(await screen.findByText(/Este papel não muda/)).toBeTruthy()
  const sankhya = within(screen.getByRole('region', { name: 'Sankhya' }))
  expect(
    sankhya
      .getAllByRole('checkbox')
      .every((box) => box.hasAttribute('disabled') || box.getAttribute('aria-disabled') === 'true'),
  ).toBe(true)
  expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull()
})

test('a ação da escrita sozinha: marcada e fixa no Dono e no Administrador, editável no Desenvolvedor, e ausente no Membro e num papel próprio (critério 17)', async () => {
  const { roles } = hub({ as: 'owner' })
  const action = 'Publicar agente que escreve sozinho'
  function checkbox() {
    return screen.getByRole('checkbox', { name: new RegExp(action) })
  }
  for (const role of ['owner', 'admin']) {
    open(`/settings/roles?role=${role}`)
    await screen.findByRole('heading', { name: 'Agentes' })
    expect(checkbox().getAttribute('aria-checked')).toBe('true')
    expect(
      checkbox().hasAttribute('disabled') || checkbox().getAttribute('aria-disabled'),
    ).toBeTruthy()
    cleanup()
  }
  roles.push(ATENDENTE)
  for (const role of ['member', 'atendente']) {
    open(`/settings/roles?role=${role}`)
    await screen.findByRole('button', { name: 'Salvar' })
    expect(screen.queryByRole('heading', { name: 'Agentes' })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: new RegExp(action) })).toBeNull()
    cleanup()
  }
  const { written } = hub({ as: 'owner' })
  open('/settings/roles?role=developer')
  await screen.findByRole('heading', { name: 'Agentes' })
  expect(checkbox().getAttribute('aria-checked')).toBe('false')
  expect(checkbox().hasAttribute('disabled')).toBe(false)
  fireEvent.click(checkbox())
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await waitFor(() => expect(written).toHaveLength(1))
  expect(written[0]?.body).toMatchObject({
    roleName: 'developer',
    data: { permission: { agent: ['publishUnattendedWrite'] } },
  })
})

test('um papel apagado: "Este papel não existe mais."', async () => {
  hub({ as: 'owner' })
  open('/settings/roles?role=fantasma')
  expect(await screen.findByText('Este papel não existe mais.')).toBeTruthy()
})

test('apagar um papel em uso mostra quem o usa e não apaga (critério 14)', async () => {
  const deletes: string[] = []
  hub({
    as: 'owner',
    roles: [...FIXED, ATENDENTE],
    people: [
      {
        personId: 'person-bruno',
        name: 'Bruno Souza',
        email: 'bruno@example.test',
        role: 'atendente',
      },
      { personId: 'person-carla', name: 'Carla Dias', email: 'carla@example.test', role: 'member' },
    ],
    invitationPages: [
      [{ email: 'outro@example.test', role: 'member' }],
      [{ email: 'dora@example.test', role: 'atendente' }],
    ],
  })
  server.use(
    http.post(DELETE_ROLE, ({ request }) => {
      deletes.push(new URL(request.url).pathname)
      return libraryRefusal('ROLE_IS_ASSIGNED_TO_MEMBERS')
    }),
  )
  open('/settings/roles?role=atendente')
  fireEvent.click(await screen.findByRole('button', { name: 'Apagar papel: Atendente' }))
  const dialog = within(await screen.findByRole('alertdialog'))
  fireEvent.click(dialog.getByRole('button', { name: 'Apagar papel' }))
  expect(await dialog.findByText(/Há pessoas com este papel/)).toBeTruthy()
  const who = await dialog.findByRole('list', { name: 'Quem usa este papel' })
  expect(who.textContent).toContain('Bruno Souza')
  expect(who.textContent).toContain('Convite para dora@example.test')
  expect(who.textContent).not.toContain('Carla Dias')
  expect(who.textContent).not.toContain('outro@example.test')
  expect(deletes).toHaveLength(1)
  expect(screen.getByRole('heading', { name: 'Atendente', hidden: true })).toBeTruthy()
})

test('apagar um papel sem ninguém: apaga e volta à lista sem ele', async () => {
  const { roles } = hub({
    as: 'owner',
    roles: [...FIXED, customRole('Estagiário', 'estagiario', ['pedidos'])],
  })
  server.use(
    http.post(DELETE_ROLE, () => {
      roles.pop()
      return HttpResponse.json({ success: true })
    }),
  )
  open('/settings/roles?role=estagiario')
  fireEvent.click(await screen.findByRole('button', { name: 'Apagar papel: Estagiário' }))
  const dialog = within(await screen.findByRole('alertdialog'))
  fireEvent.click(dialog.getByRole('button', { name: 'Apagar papel' }))
  expect(await screen.findByText('Sua empresa ainda não criou papéis.')).toBeTruthy()
})

test('Membro e Desenvolvedor não veem o item Papéis, e o endereço dá não encontrado (critério 13)', async () => {
  for (const as of ['member', 'developer'] as const) {
    hub({ as })
    const { unmount } = open('/settings/people')
    expect(await screen.findAllByRole('link', { name: /Pessoas e convites/ })).toBeTruthy()
    expect(screen.queryByRole('link', { name: /Papéis/ })).toBeNull()
    unmount()
    open('/settings/roles')
    expect(await screen.findByText('Não encontramos o que você procurou.')).toBeTruthy()
    cleanup()
  }
})

test('o dono vê o item Papéis em Configurações', async () => {
  hub({ as: 'owner' })
  open('/settings/people')
  expect(await screen.findByRole('link', { name: /Papéis/ })).toBeTruthy()
})

test('a lista de papéis não abre: "Não deu para carregar os papéis." e Tentar de novo lê outra vez', async () => {
  hub({ as: 'owner' })
  let fail = true
  server.use(
    http.get(LIST_ROLES, () => (fail ? new HttpResponse(null, { status: 500 }) : undefined)),
  )
  open('/settings/roles')
  expect(await screen.findByText('Não deu para carregar os papéis.')).toBeTruthy()
  fail = false
  server.use(http.get(LIST_ROLES, () => HttpResponse.json([])))
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
  expect(await screen.findByText('Papéis de fábrica')).toBeTruthy()
})
