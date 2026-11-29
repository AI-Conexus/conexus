import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { createTestDatabase } from '../../platform/test-database.ts'
import { call, id, personOn, post } from './test-hub.ts'
import {
  CREATE_ROLE,
  codeOf,
  DELETE_ROLE,
  LIST_ROLES,
  libraryCall,
  memberIdOf,
  plantCompany,
  UPDATE_MEMBER_ROLE,
  UPDATE_ROLE,
} from './test-library.ts'
import {
  ATENDENTE,
  createRole,
  deleteRole,
  everyRead,
  FINANCEIRO,
  memberMay,
  roleOf,
  roles,
  statementsOf,
  UNATTENDED,
  updateRole,
  world,
} from './test-roles.ts'

test('a soma da linha semeada: o Better Auth soma a linha da empresa ao papel fixo, sob o adaptador Drizzle do Hub', async (t) => {
  const database = await createTestDatabase(t)
  const ownerId = id()
  await database.asOwner('insert into auth.user (id, name, email) values ($1, $1, $2)', [
    ownerId,
    `${ownerId}@example.test`,
  ])
  const companyId = await plantCompany(database, ownerId)
  await database.asOwner(`delete from auth.organization_role where company_id = $1`, [companyId])
  const permitted = await memberMay(database, companyId, ownerId)
  const sankhya = { connector_sankhya: ['pedidos'] }
  assert.equal(await permitted(sankhya), false)
  await database.asOwner(
    `insert into auth.organization_role (id, company_id, role, permission, label, created_at)
      values ($1, $2, 'member', $3, 'Membro', now())`,
    [randomUUID(), companyId, JSON.stringify(sankhya)],
  )
  assert.equal(await permitted(sankhya), true)
  assert.equal(await permitted({ connector_sankhya: ['clientes'] }), false)
  assert.equal(await permitted({ assistant: ['ask'] }), true)
})

test('a lista dos papéis: a biblioteca lista as linhas da empresa, Desenvolvedor e Membro com toda leitura, a quem é da empresa', async (t) => {
  const w = await world(t)
  const list = await roles(w)
  assert.deepEqual(
    list.map((one) => [one.role, one.label]),
    [
      ['developer', 'Desenvolvedor'],
      ['member', 'Membro'],
    ],
  )
  assert.deepEqual(roleOf(list, 'developer').permission, statementsOf(everyRead))
  assert.deepEqual(roleOf(list, 'member').permission, statementsOf(everyRead))
  assert.deepEqual(await roles(w, w.admin), list)
  assert.deepEqual(await roles(w, w.bruno), list)
  const outsider = await personOn(w.hub, { name: 'Fabi Reis', email: 'fabi@example.test' })
  const refused = await libraryCall(w.hub, outsider, {
    method: 'GET',
    url: `${LIST_ROLES}?organizationId=${w.companyId}`,
  })
  assert.deepEqual(
    [refused.statusCode, codeOf(refused)],
    [403, 'YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION'],
  )
})

test('criar um papel: o nome sai do rótulo, a base do membro entra com os conectores, e uma segunda criação igual é recusada', async (t) => {
  const w = await world(t)
  const created = await createRole(w, w.ana, ATENDENTE)
  assert.equal(created.statusCode, 200, created.body)
  const made = Object(created.json()).roleData
  assert.deepEqual([made.role, made.label], ['atendente', 'Atendente'])
  assert.deepEqual(made.permission.connector_sankhya, ['pedidos'])
  assert.deepEqual(made.permission.assistant, ['ask'])
  const again = await createRole(w, w.admin, { ...ATENDENTE, label: ' atendente ' })
  assert.deepEqual([again.statusCode, codeOf(again)], [400, 'ROLE_NAME_IS_ALREADY_TAKEN'])
  const accented = await createRole(w, w.admin, { label: 'Gerência Ágil', connectors: {} })
  assert.equal(Object(accented.json()).roleData.role, 'gerencia-agil')
  assert.equal(
    (
      await w.hub.test.asOwner(
        'select count(*)::int as n from auth.organization_role where company_id = $1',
        [w.companyId],
      )
    )[0]?.n,
    4,
  )
  const given = await libraryCall(w.hub, w.ana, {
    method: 'POST',
    url: UPDATE_MEMBER_ROLE,
    body: {
      memberId: await memberIdOf(w.hub, w.companyId, w.bruno.id),
      role: 'atendente',
      organizationId: w.companyId,
    },
  })
  assert.equal(given.statusCode, 200, given.body)
  const project = await post(w.hub, w.bruno, `${w.base}/projects`, { name: 'Vendas' })
  assert.equal(project.statusCode, 201)
  const company = await call(w.hub, w.bruno, 'GET', w.base)
  assert.equal(Object(company.json()).role, 'atendente')
})

test('o papel recusado: quem não gerencia, 403, e nada muda', async (t) => {
  const w = await world(t)
  const before = await roles(w)
  const denied = [
    [CREATE_ROLE, 'YOU_ARE_NOT_ALLOWED_TO_CREATE_A_ROLE'],
    [UPDATE_ROLE, 'YOU_ARE_NOT_ALLOWED_TO_UPDATE_A_ROLE'],
    [DELETE_ROLE, 'YOU_ARE_NOT_ALLOWED_TO_DELETE_A_ROLE'],
  ] as const
  for (const person of [w.developer, w.bruno]) {
    for (const [url, code] of denied) {
      const response = await libraryCall(w.hub, person, {
        method: 'POST',
        url,
        body: {
          organizationId: w.companyId,
          role: 'x',
          roleName: 'member',
          permission: {},
          data: { permission: {} },
          additionalFields: { label: 'X' },
        },
      })
      assert.deepEqual([response.statusCode, codeOf(response)], [403, code], url)
    }
  }
  assert.deepEqual(await roles(w), before)
})

test('o papel recusado: o que o kit não tem e o que não é conector, recusado pelo gancho; o nome de um fixo é tomado; Dono e Administrador não mudam; e nada muda', async (t) => {
  const w = await world(t)
  const before = await roles(w)
  const refusals: [Parameters<typeof createRole>[2], string][] = [
    [{ ...ATENDENTE, connectors: { nenhum: ['pedidos'] } }, 'ROLE_CONNECTOR_UNKNOWN'],
    [{ ...ATENDENTE, connectors: { sankhya: ['naoExiste'] } }, 'ROLE_CONNECTOR_UNKNOWN'],
    [{ ...ATENDENTE, connectors: { 'mercado-livre': ['consultar'] } }, 'ROLE_CONNECTOR_UNKNOWN'],
    [{ ...ATENDENTE, label: '!!!' }, 'ROLE_LABEL_INVALID'],
    [{ ...ATENDENTE, label: 'x'.repeat(41) }, 'ROLE_LABEL_INVALID'],
  ]
  for (const [input, code] of refusals) {
    const response = await createRole(w, w.ana, input)
    assert.deepEqual([response.statusCode, codeOf(response)], [400, code], JSON.stringify(input))
  }
  for (const more of [
    { ac: ['delete'] },
    { member: ['delete'] },
    { project: ['create', 'delete'] },
  ]) {
    const response = await createRole(w, w.ana, ATENDENTE, more)
    assert.deepEqual([response.statusCode, codeOf(response)], [400, 'ROLE_PERMISSION_REFUSED'])
  }
  for (const label of [
    'Owner',
    'Admin',
    'Developer',
    'Member',
    'Dono',
    'Administrador',
    'Desenvolvedor',
    'Membro',
  ]) {
    const response = await createRole(w, w.ana, { label, connectors: {} })
    assert.deepEqual(
      [response.statusCode, codeOf(response)],
      [400, 'ROLE_NAME_IS_ALREADY_TAKEN'],
      label,
    )
  }
  for (const fixed of ['owner', 'admin']) {
    const change = await updateRole(w, w.ana, fixed, {})
    assert.deepEqual([change.statusCode, codeOf(change)], [400, 'ROLE_NOT_FOUND'], fixed)
  }
  for (const fixed of ['owner', 'admin', 'developer', 'member']) {
    const response = await deleteRole(w, w.ana, fixed)
    assert.deepEqual(
      [response.statusCode, codeOf(response)],
      [400, 'CANNOT_DELETE_A_PRE_DEFINED_ROLE'],
      fixed,
    )
  }
  const missing = await updateRole(w, w.ana, 'fantasma', {})
  assert.deepEqual([missing.statusCode, codeOf(missing)], [400, 'ROLE_NOT_FOUND'])
  const renamed = await updateRole(w, w.ana, 'member', statementsOf(everyRead), {
    roleName: 'outro',
  })
  assert.deepEqual([renamed.statusCode, codeOf(renamed)], [400, 'ROLE_NAME_CHANGE_REFUSED'])
  assert.deepEqual(await roles(w), before)
})

test('mudar o Membro: tirar o Financeiro some, e um papel próprio muda sem perder a base', async (t) => {
  const w = await world(t)
  const without = {
    ...everyRead,
    sankhya: (everyRead.sankhya ?? []).filter((one) => !FINANCEIRO.includes(one)),
  }
  const changed = await updateRole(w, w.admin, 'member', statementsOf(without))
  assert.equal(changed.statusCode, 200, changed.body)
  const list = await roles(w)
  assert.deepEqual(roleOf(list, 'member').permission, statementsOf(without))
  assert.deepEqual(roleOf(list, 'developer').permission, statementsOf(everyRead))

  await createRole(w, w.ana, ATENDENTE)
  const own = await updateRole(
    w,
    w.ana,
    'atendente',
    statementsOf({ sankhya: ['clientes', 'pedidos'], 'mercado-livre': ['anuncios'] }),
  )
  assert.equal(own.statusCode, 200, own.body)
  const held = roleOf(await roles(w), 'atendente').permission
  assert.deepEqual(held.connector_sankhya, ['clientes', 'pedidos'])
  assert.deepEqual(held['connector_mercado-livre'], ['anuncios'])
  assert.deepEqual(held.assistant, ['ask'])
})

test('a ação da escrita sozinha (D1-a): só o Desenvolvedor a recebe pela linha da empresa, e o Membro e um papel próprio a recusam', async (t) => {
  const w = await world(t)
  async function may() {
    const read = await call(w.hub, w.developer, 'GET', w.base)
    return Object(Object(read.json()).may).publishUnattendedWrite
  }
  assert.equal(await may(), false)
  const given = await updateRole(w, w.ana, 'developer', {
    ...statementsOf(everyRead),
    agent: [UNATTENDED],
  })
  assert.equal(given.statusCode, 200, given.body)
  assert.equal(await may(), true)
  const taken = await updateRole(w, w.admin, 'developer', statementsOf(everyRead))
  assert.equal(taken.statusCode, 200)
  assert.equal(await may(), false)
  await createRole(w, w.ana, ATENDENTE)
  for (const role of ['member', 'atendente']) {
    const change = await updateRole(w, w.ana, role, { agent: [UNATTENDED] })
    assert.deepEqual([change.statusCode, codeOf(change)], [400, 'UNATTENDED_NOT_BUILDER'], role)
  }
  const created = await createRole(
    w,
    w.ana,
    { label: 'Outro', connectors: {} },
    { agent: [UNATTENDED] },
  )
  assert.deepEqual([created.statusCode, codeOf(created)], [400, 'UNATTENDED_NOT_BUILDER'])
  const viaId = await libraryCall(w.hub, w.ana, {
    method: 'POST',
    url: UPDATE_ROLE,
    body: {
      organizationId: w.companyId,
      roleId: String(
        Object(
          (
            await w.hub.test.asOwner(
              `select id from auth.organization_role where company_id = $1 and role = 'member'`,
              [w.companyId],
            )
          )[0],
        ).id,
      ),
      data: { permission: { agent: [UNATTENDED] } },
    },
  })
  assert.deepEqual([viaId.statusCode, codeOf(viaId)], [400, 'UNATTENDED_NOT_BUILDER'])
})
