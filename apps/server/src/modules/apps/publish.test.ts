import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf, memberOn } from '../../platform/identity/test-library.ts'
import { queued, withOwnerLock } from '../../testing/test-database.ts'
import { CARLA, call, personOn, post } from '../../testing/test-hub.ts'
import { companyForVersions, folder, listed, plantLakeTable, send } from './test-versions.ts'

function versionOf(response: { json(): unknown }) {
  return Object(Object(response.json()).version)
}

async function pointers(subject: Awaited<ReturnType<typeof companyForVersions>>) {
  const [row] = await subject.hub.test.asOwner(
    `select v.number as live, p.number as published
       from apps.app a
       left join apps.app_version v on v.id = a.live_version_id
       left join apps.app_version p on p.id = a.published_version_id`,
  )
  return row
}

test('publicar: 200, só o ponteiro publicado muda, e de novo é o mesmo', async (t) => {
  const subject = await companyForVersions(t)
  const { hub, ana, bruno, versions, companyId } = subject
  const diego = await memberOn(hub, companyId, CARLA, 'developer')
  await subject.give(diego)
  await send(subject, ana)
  await send(subject, ana, folder({}, '#6b2fa3'))
  const route = `${versions.replace(/\/versions$/, '')}/published-version`
  assert.deepEqual(await pointers(subject), { live: 2, published: null })
  // A developer publishes (step 24.3.4): Diego is no owner or administrator.
  const published = await call(hub, diego, 'PUT', route, { number: 1 })
  assert.equal(published.statusCode, 200, published.body)
  assert.deepEqual([versionOf(published).number, versionOf(published).published], [1, true])
  assert.equal(versionOf(published).live, false)
  const expected = [
    [2, true, false],
    [1, false, true],
  ]
  async function shown() {
    return (await listed(subject)).map((version) => [
      version.number,
      version.live,
      version.published,
    ])
  }
  assert.deepEqual(await shown(), expected)
  assert.deepEqual(await pointers(subject), { live: 2, published: 1 })
  const again = await call(hub, ana, 'PUT', route, { number: 1 })
  assert.equal(again.statusCode, 200, again.body)
  assert.deepEqual(await shown(), expected)
  assert.deepEqual(await pointers(subject), { live: 2, published: 1 })
  // A developer in the Projeto lists too.
  const read = await call(hub, bruno, 'GET', versions)
  assert.equal(read.statusCode, 200, read.body)
})

test('não há como passar o app publicado a outra pessoa: a rota responde 404', async (t) => {
  const subject = await companyForVersions(t)
  const { hub, ana, versions } = subject
  await send(subject, ana)
  const project = versions.replace(/\/versions$/, '')
  const published = await call(hub, ana, 'PUT', `${project}/published-version`, { number: 1 })
  assert.equal(published.statusCode, 200, published.body)
  const passed = await call(hub, ana, 'PUT', `${project}/app/publisher`, { personId: ana.id })
  assert.equal(passed.statusCode, 404, passed.body)
})

test('quem publica: o dono, o administrador e o desenvolvedor no Projeto; o membro, 404, e a versão publicada não muda', async (t) => {
  const subject = await companyForVersions(t)
  const { hub, ana, companyId, versions } = subject
  const caio = await memberOn(
    hub,
    companyId,
    { name: 'Caio Mota', email: 'caio@example.test' },
    'member',
  )
  const admin = await memberOn(hub, companyId, CARLA, 'admin')
  const developer = await memberOn(
    hub,
    companyId,
    { name: 'Diego Reis', email: 'diego@example.test' },
    'developer',
  )
  await subject.give(developer)
  await send(subject, ana)
  await send(subject, ana, folder({}, '#6b2fa3'))
  await send(subject, ana, folder({}, '#2fa36b'))
  const route = `${versions.replace(/\/versions$/, '')}/published-version`
  const refused = await call(hub, caio, 'PUT', route, { number: 1 })
  assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'])
  assert.deepEqual(await pointers(subject), { live: 3, published: null })
  for (const [number, who] of [
    [1, ana],
    [2, admin],
    [3, developer],
  ] as const) {
    const answer = await call(hub, who, 'PUT', route, { number })
    assert.equal(answer.statusCode, 200, answer.body)
    assert.deepEqual(await pointers(subject), { live: 3, published: number })
  }
  const stillRefused = await call(hub, caio, 'PUT', route, { number: 1 })
  assert.equal(stillRefused.statusCode, 404)
  assert.deepEqual(await pointers(subject), { live: 3, published: 3 })
})

test('tirado no meio da publicação: 404 e o publicado fica', async (t) => {
  const subject = await companyForVersions(t)
  const { hub, ana, companyId, versions } = subject
  // An administrator has no row in project_member: only the lock on the member's row stops this.
  const admin = await memberOn(hub, companyId, CARLA, 'admin')
  await send(subject, ana)
  await send(subject, ana, folder({}, '#6b2fa3'))
  const route = `${versions.replace(/\/versions$/, '')}/published-version`
  const first = await call(hub, ana, 'PUT', route, { number: 1 })
  assert.equal(first.statusCode, 200, first.body)
  const refused = await withOwnerLock(
    hub.test,
    'delete from auth.member where company_id = $1 and user_id = $2',
    [companyId, admin.id],
    async (release) => {
      const asked = call(hub, admin, 'PUT', route, { number: 2 })
      await queued(hub.test, 1, asked)
      await release()
      return asked
    },
  )
  assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'])
  assert.deepEqual(await pointers(subject), { live: 2, published: 1 })
})

test('publicar: as recusas, e o envio em curso não atrapalha', async (t) => {
  const subject = await companyForVersions(t)
  const { hub, ana, projects, versions, companyId } = subject
  const one = await send(subject, ana)
  const route = `${versions.replace(/\/versions$/, '')}/published-version`
  // Estoque has versions 1 and 2, and Pedidos only the 1: the 2 is another Projeto's, and no 9 is.
  const estoque = Object((await post(hub, ana, projects, { name: 'Estoque' })).json()).project
  const inEstoque = { projectId: String(estoque.id) }
  await send(subject, ana, folder(), inEstoque)
  await send(subject, ana, folder({}, '#6b2fa3'), inEstoque)
  const refused = [
    await call(hub, ana, 'PUT', route, { number: 9 }),
    await call(hub, ana, 'PUT', route, { number: 2 }),
  ]
  assert.deepEqual(
    refused.map((answer) => [answer.statusCode, codeOf(answer)]),
    Array(2).fill([404, 'APP_VERSION_NOT_FOUND']),
  )
  for (const [state, extra] of [
    ['failed', ", failure = 'APP_VERSION_FAILED'"],
    ['sending', ''],
    ['pruning', ''],
  ] as const) {
    await hub.test.asOwner(
      `update apps.app_version set state = '${state}'${extra} where number = $1
        and project_id = $2`,
      [1, subject.projectId],
    )
    const answer = await call(hub, ana, 'PUT', route, { number: 1 })
    assert.deepEqual([answer.statusCode, codeOf(answer)], [404, 'APP_VERSION_NOT_FOUND'], state)
  }
  await hub.test.asOwner(
    `update apps.app_version set state = 'ready', failure = null where number = 1 and project_id = $1`,
    [subject.projectId],
  )
  // An outsider and a Projeto that does not exist are the same not-found (S10).
  const carla = await personOn(hub, CARLA)
  const outsider = await call(hub, carla, 'PUT', route, { number: 1 })
  assert.deepEqual([outsider.statusCode, codeOf(outsider)], [404, 'NOT_FOUND'])
  const ghost = `/api/companies/${companyId}/projects/${'z'.repeat(32)}/published-version`
  const missing = await call(hub, ana, 'PUT', ghost, { number: 1 })
  assert.deepEqual([missing.statusCode, codeOf(missing)], [404, 'NOT_FOUND'])
  // A send in course, with its claim held for a minute, neither refuses it nor is failed by it.
  const sending = 'c'.repeat(32)
  await hub.test.asOwner(
    `insert into apps.app_version(id, company_id, project_id, number, state, manifest, digest,
       sent_by, attempt_key, created_at)
     select $1, company_id, project_id, 9, 'sending', '{}', repeat('0', 64), 'x', 'k', now()
       from apps.app where project_id = $2`,
    [sending, subject.projectId],
  )
  await hub.test.asOwner(
    `update apps.app set sending_version_id = $1, claimed_until = now() + interval '1 minute'
      where project_id = $2`,
    [sending, subject.projectId],
  )
  const during = await call(hub, ana, 'PUT', route, { number: one.number })
  assert.equal(during.statusCode, 200, during.body)
  const [held] = await hub.test.asOwner(
    'select state from apps.app_version where number = 9 and project_id = $1',
    [subject.projectId],
  )
  assert.deepEqual(held, { state: 'sending' })
})

test('quem publica precisa ler as tabelas', async (t) => {
  const subject = await companyForVersions(t)
  const { hub, ana, companyId, versions } = subject
  await plantLakeTable(subject, 'sankhya__tgfcab', ['nunota'])
  await plantLakeTable(subject, 'sankhya__tgfite', ['codprod'])
  const developer = await memberOn(hub, companyId, CARLA, 'developer')
  await subject.give(developer)
  const notas = { alias: 'notas', table: 'sankhya__tgfcab', columns: ['nunota'] }
  await send(subject, ana, folder({ data: [notas] }))
  const route = `${versions.replace(/\/versions$/, '')}/published-version`
  const refused = await call(hub, developer, 'PUT', route, { number: 1 })
  assert.equal(refused.statusCode, 409, refused.body)
  assert.equal(codeOf(refused), 'NOT_IN_ROLE')
  assert.deepEqual(await pointers(subject), { live: 1, published: null })
  // The Prévia moves the alias to another table: the first version has no union with it.
  const itens = { alias: 'notas', table: 'sankhya__tgfite', columns: ['codprod'] }
  await send(subject, ana, folder({ data: [itens] }))
  const changed = await call(hub, ana, 'PUT', route, { number: 1 })
  assert.equal(codeOf(changed), 'APP_DATA_CHANGED', changed.body)
  await hub.test.asOwner('delete from copies.lake_table where name = $1', ['sankhya__tgfite'])
  const gone = await call(hub, ana, 'PUT', route, { number: 2 })
  assert.equal(codeOf(gone), 'APP_DATA_NOT_FOUND', gone.body)
  assert.deepEqual(await pointers(subject), { live: 2, published: null })
})
