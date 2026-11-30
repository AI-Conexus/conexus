import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TEST_APPS_DOMAIN } from '../../platform/test-database.ts'
import { companyForVersions, folder, send } from '../apps/test-versions.ts'
import type { Person } from '../identity/test-hub.ts'
import { ANA_OWNER, BRUNO, CARLA, call, hubWithMail, personOn, post } from '../identity/test-hub.ts'
import { codeOf, memberOn, plantCompany } from '../identity/test-library.ts'
import { companyWithMember } from './test-company-with-member.ts'

test('criar: o membro cria, só o primeiro Projeto chama o Neon e o banco da empresa fica pronto', async (t) => {
  const { hub, bruno, companyId, projects } = await companyWithMember(t)
  const first = await post(hub, bruno, projects, { name: '  Pedidos ' })
  assert.equal(first.statusCode, 201)
  const { project } = Object(first.json())
  assert.deepEqual(project, {
    id: project.id,
    name: 'Pedidos',
    createdAt: project.createdAt,
    mayDelete: false,
    mayPublish: false,
    mayReassign: false,
    unanswered: false,
    publishRequest: null,
    address: `pedidos--empresa-${companyId.slice(0, 8)}.${TEST_APPS_DOMAIN}`,
    previewAddress: `pedidos--empresa-${companyId.slice(0, 8)}--previa.${TEST_APPS_DOMAIN}`,
    appVersion: null,
    publishedVersion: null,
  })
  assert.match(project.id, /^[0-9a-f]{32}$/)
  const second = await post(hub, bruno, projects, { name: 'Estoque' })
  assert.equal(second.statusCode, 201)
  assert.deepEqual(hub.neon.calls, ['find', 'create'])
  const [neonProject] = hub.neon.projects()
  assert.equal(neonProject?.name, `empresa-${companyId.slice(0, 8)}-${companyId}`)
  assert.deepEqual(
    await hub.test.asOwner(
      `select state, neon_project_id, claimed_until from projects.company_database`,
    ),
    [{ state: 'ready', neon_project_id: neonProject?.id, claimed_until: null }],
  )
  assert.deepEqual(await hub.test.asOwner(`select name from projects.project order by name`), [
    { name: 'Estoque' },
    { name: 'Pedidos' },
  ])
})

test('criar: membro de outra empresa, quem não é membro e a Central recebem 404 nas quatro rotas', async (t) => {
  const { hub, ana, projects } = await companyWithMember(t)
  const made = await post(hub, ana, projects, { name: 'Pedidos' })
  const url = `${projects}/${Object(made.json()).project.id}`
  const carla = await personOn(hub, CARLA)
  await plantCompany(hub.test, carla.id, 'Outra Empresa')
  const central = await personOn(hub, {
    name: 'Central',
    email: 'central@example.test',
    role: 'admin',
  })
  for (const outsider of [carla, central]) {
    const answers = await Promise.all([
      call(hub, outsider, 'GET', projects),
      call(hub, outsider, 'GET', url),
      post(hub, outsider, projects, { name: 'Invasor' }),
      call(hub, outsider, 'DELETE', url, { name: 'Pedidos' }),
    ])
    assert.deepEqual(
      answers.map((response) => response.statusCode),
      [404, 404, 404, 404],
    )
    assert.deepEqual(answers.map(codeOf), Array(4).fill('NOT_FOUND'))
  }
  assert.equal(hub.neon.calls.filter((name) => name === 'create').length, 1)
  assert.deepEqual(await hub.test.asOwner(`select count(*)::int as n from projects.project`), [
    { n: 1 },
  ])
})

test('repetir: dois cliques com uma chave dão um Projeto; a chave com outro nome é 409', async (t) => {
  const { hub, bruno, projects } = await companyWithMember(t)
  const key = '8f2c1d3e-5a4b-4c6d-9e7f-0a1b2c3d4e5f'
  const [one, two] = await Promise.all([
    post(hub, bruno, projects, { name: 'Pedidos' }, key),
    post(hub, bruno, projects, { name: 'Pedidos' }, key),
  ])
  const statuses = [one.statusCode, two.statusCode].sort()
  assert.ok(statuses[0] === 201 && (statuses[1] === 201 || statuses[1] === 409), String(statuses))
  const again = await post(hub, bruno, projects, { name: 'Pedidos' }, key)
  assert.equal(again.statusCode, 201)
  assert.deepEqual(await hub.test.asOwner(`select count(*)::int as n from projects.project`), [
    { n: 1 },
  ])
  const other = await post(hub, bruno, projects, { name: 'Estoque' }, key)
  assert.equal(other.statusCode, 409)
  assert.equal(codeOf(other), 'IDEMPOTENCY_CONFLICT')
})

test('repetir: o mesmo nome em outra caixa é 409 PROJECT_NAME_TAKEN, também dois ao mesmo tempo', async (t) => {
  const { hub, bruno, projects } = await companyWithMember(t)
  assert.equal((await post(hub, bruno, projects, { name: 'Ação' })).statusCode, 201)
  const taken = await post(hub, bruno, projects, { name: 'AÇÃO' })
  assert.equal(taken.statusCode, 409)
  assert.equal(codeOf(taken), 'PROJECT_NAME_TAKEN')
  const both = await Promise.all([
    post(hub, bruno, projects, { name: 'Estoque' }),
    post(hub, bruno, projects, { name: 'ESTOQUE' }),
  ])
  assert.deepEqual(both.map((response) => response.statusCode).sort(), [201, 409])
  assert.deepEqual(await hub.test.asOwner(`select count(*)::int as n from projects.project`), [
    { n: 2 },
  ])
})

test('criar: a empresa de um dono sem outro membro cria também; o nome vazio é 400', async (t) => {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id)
  const projects = `/api/companies/${companyId}/projects`
  assert.equal((await post(hub, ana, projects, { name: '   ' })).statusCode, 400)
  const made = await post(hub, ana, projects, { name: 'Pedidos' })
  assert.equal(made.statusCode, 201)
  assert.equal(Object(made.json()).project.mayDelete, true)
})

test('endereço: o nome e o apelido; "Acao" após "Ação" é 409, menos de três letras 422, sem apelido 409', async (t) => {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id, 'Empresa A', 'empresa-a')
  const projects = `/api/companies/${companyId}/projects`
  const made = await post(hub, ana, projects, { name: 'Ação' })
  assert.equal(made.statusCode, 201)
  assert.equal(Object(made.json()).project.address, `acao--empresa-a.${TEST_APPS_DOMAIN}`)
  const read = await call(hub, ana, 'GET', `${projects}/${Object(made.json()).project.id}`)
  assert.equal(Object(read.json()).project.address, `acao--empresa-a.${TEST_APPS_DOMAIN}`)
  const answers = await Promise.all(
    ['Acao', 'TI', 'R&D'].map((name) => post(hub, ana, projects, { name })),
  )
  assert.deepEqual(
    answers.map((response) => [response.statusCode, codeOf(response)]),
    [
      [409, 'PROJECT_ADDRESS_TAKEN'],
      [422, 'PROJECT_NAME_NO_ADDRESS'],
      [422, 'PROJECT_NAME_NO_ADDRESS'],
    ],
  )
  const pending = await plantCompany(hub.test, ana.id, 'Empresa B', null)
  const early = await post(hub, ana, `/api/companies/${pending}/projects`, { name: 'Pedidos' })
  assert.equal(early.statusCode, 409)
  assert.equal(codeOf(early), 'COMPANY_SETUP_PENDING')
  assert.deepEqual(hub.neon.calls, ['find', 'create'])
  assert.deepEqual(await hub.test.asOwner(`select name, host_label from projects.project`), [
    { name: 'Ação', host_label: 'acao--empresa-a' },
  ])
})

test('as versões na lista: cada Projeto traz appVersion e publishedVersion, null antes do primeiro app e da primeira publicação, os mesmos números que o Projeto lido (9)', async (t) => {
  const subject = await companyForVersions(t)
  const { hub, ana, bruno, projects, projectId } = subject
  const made = await post(hub, ana, projects, { name: 'Recados' })
  const otherId = String(Object(made.json()).project.id)
  async function listedFor(person: Person) {
    const read = await call(hub, person, 'GET', projects)
    assert.equal(read.statusCode, 200, read.body)
    return Object(read.json()).projects.map(
      (each: Record<string, unknown>) =>
        [each.name, each.appVersion, each.publishedVersion] as const,
    )
  }
  assert.deepEqual(await listedFor(ana), [
    ['Pedidos', null, null],
    ['Recados', null, null],
  ])
  assert.equal((await send(subject, ana)).preview?.state, 'ready')
  assert.equal((await send(subject, ana, folder({}, '#6b2fa3'))).preview?.state, 'ready')
  const published = await call(hub, ana, 'PUT', `${projects}/${projectId}/published-version`, {
    number: 1,
  })
  assert.equal(published.statusCode, 200, published.body)
  const expected = [
    ['Pedidos', 2, 1],
    ['Recados', null, null],
  ]
  assert.deepEqual(await listedFor(ana), expected)
  assert.deepEqual(await listedFor(bruno), expected)
  for (const id of [projectId, otherId]) {
    const one = Object((await call(hub, ana, 'GET', `${projects}/${id}`)).json()).project
    const row = Object((await call(hub, ana, 'GET', projects)).json()).projects.find(
      (each: { id: string }) => each.id === id,
    )
    assert.deepEqual([row.appVersion, row.publishedVersion], [one.appVersion, one.publishedVersion])
  }
})

test('o pedido aberto: o Projeto lido e o criado de novo trazem mayPublish e o pedido como cada um o vê', async (t) => {
  const { hub, ana, bruno, companyId, projects } = await companyWithMember(t)
  const carla = await memberOn(hub, companyId, CARLA, 'developer')
  const key = crypto.randomUUID()
  const made = await post(hub, bruno, projects, { name: 'Encomendas' }, key)
  const projectId = String(Object(made.json()).project.id)
  const requestId = crypto.randomUUID()
  await hub.test.asOwner(
    `insert into requests.request (id, attempt_key, company_id, requested_by, project_id, kind,
       number, message, state, created_at)
     values ($1::uuid, $1::text, $2, $3, $4, 'PUBLISH_APP_VERSION', 5, 'pronta para a loja',
       'PENDING', '2026-11-05T10:00:00Z')`,
    [requestId, companyId, bruno.id, projectId],
  )
  async function seenBy(person: Person) {
    const read = await call(hub, person, 'GET', `${projects}/${projectId}`)
    assert.equal(read.statusCode, 200, read.body)
    const { mayPublish, publishRequest } = Object(read.json()).project
    return { mayPublish, publishRequest }
  }
  const request = {
    id: requestId,
    number: 5,
    message: 'pronta para a loja',
    requestedBy: { name: BRUNO.name },
    createdAt: '2026-11-05T10:00:00.000Z',
    opens: [],
  }
  assert.deepEqual(await seenBy(bruno), {
    mayPublish: false,
    publishRequest: { ...request, mayDecide: false, mayCancel: true },
  })
  assert.deepEqual(await seenBy(ana), {
    mayPublish: true,
    publishRequest: { ...request, mayDecide: true, mayCancel: false },
  })
  assert.deepEqual(await seenBy(carla), {
    mayPublish: true,
    publishRequest: { ...request, mayDecide: false, mayCancel: false },
  })
  const again = await post(hub, bruno, projects, { name: 'Encomendas' }, key)
  assert.equal(again.statusCode, 201, again.body)
  assert.deepEqual(Object(again.json()).project.publishRequest, {
    ...request,
    mayDecide: false,
    mayCancel: true,
  })
  await hub.test.asOwner(`update requests.request set state = 'CANCELLED'`)
  assert.deepEqual(await seenBy(bruno), { mayPublish: false, publishRequest: null })
  // A request of another company never shows, nor is decided (the row policy).
  const other = await plantCompany(hub.test, ana.id, 'Outra Empresa')
  const decided = await post(hub, ana, `/api/companies/${other}/requests/${requestId}/decision`, {
    decision: 'APPROVE',
  })
  assert.deepEqual([decided.statusCode, codeOf(decided)], [404, 'NOT_FOUND'])
})

test('a busca: q acha pelo nome sem diferenciar caixa, \\, % e _ valem como letra, a ficha traz a página seguinte da mesma busca, e q vazio ou longo é 400 (26)', async (t) => {
  const { hub, ana, bruno, projects } = await companyWithMember(t)
  const names = [
    ...Array.from({ length: 56 }, (_, index) => `Filler ${String(index).padStart(2, '0')}`),
    'Ação',
    '500',
    'Meta 50% vendas',
    'Lote 5_0 norte',
    'C:\\dados',
  ]
  for (const name of names) {
    const made = await post(hub, ana, projects, { name })
    assert.equal(made.statusCode, 201, `${name}: ${made.body}`)
  }
  type Listed = { projects: { name: string }[]; next: { kind: string; page?: string } }
  async function search(person: Person, query: string): Promise<Listed> {
    const read = await call(hub, person, 'GET', `${projects}?${query}`)
    assert.equal(read.statusCode, 200, read.body)
    return Object(read.json())
  }
  function at(q: string, page?: string) {
    const query = new URLSearchParams({ q })
    if (page !== undefined) query.set('page', page)
    return query.toString()
  }
  function namesOf(listed: Listed) {
    return listed.projects.map((each) => each.name)
  }
  assert.equal((await search(ana, '')).projects.length, 50)
  assert.deepEqual(namesOf(await search(ana, at('ÇÃO'))), ['Ação'])
  assert.deepEqual(namesOf(await search(bruno, at('ação'))), ['Ação'])
  assert.deepEqual(namesOf(await search(ana, at('50%'))), ['Meta 50% vendas'])
  assert.deepEqual(namesOf(await search(ana, at('5_0'))), ['Lote 5_0 norte'])
  assert.deepEqual(namesOf(await search(ana, at('\\d'))), ['C:\\dados'])
  assert.deepEqual(namesOf(await search(ana, at('  norte  '))), ['Lote 5_0 norte'])
  assert.deepEqual(namesOf(await search(ana, at('inexistente'))), [])
  const first = await search(ana, at('filler'))
  assert.equal(first.projects.length, 50)
  assert.equal(first.next.kind, 'MORE')
  const second = await search(ana, at('filler', first.next.page))
  assert.deepEqual(namesOf(second), names.slice(50, 56))
  assert.deepEqual(second.next, { kind: 'END' })
  for (const bad of [at('   '), at('a'.repeat(101))]) {
    const refused = await call(hub, ana, 'GET', `${projects}?${bad}`)
    assert.deepEqual([refused.statusCode, codeOf(refused)], [400, 'REQUEST_MALFORMED'])
  }
  const carla = await personOn(hub, CARLA)
  await plantCompany(hub.test, carla.id, 'Outra Empresa')
  for (const query of ['', at('Filler')]) {
    const refused = await call(hub, carla, 'GET', `${projects}?${query}`)
    assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'])
  }
})
