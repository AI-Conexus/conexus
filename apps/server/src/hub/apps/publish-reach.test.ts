import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { dataSchema, ProjectId, publishLogin } from '@conexus/hub-api'
import { queryAsLogin } from '../../platform/test-app-logins.ts'
import { grantsOf, NO_LAKE } from '../access/test-grants.ts'
import type { Person } from '../identity/test-hub.ts'
import { call, post } from '../identity/test-hub.ts'
import { codeOf, memberOn } from '../identity/test-library.ts'
import { companyForVersions, folder, plantLakeTable, send } from './test-versions.ts'

const NOTAS = { alias: 'notas', table: 'sankhya_tgfcab', columns: ['nunota'] }
const BIA = { name: 'Bia Lima', email: 'bia@example.test' }

/** Pedidos with version 1 sent by Ana with no data, and Bia a developer with no grant. */
async function world(t: TestContext) {
  const subject = await companyForVersions(t)
  const { tableId } = await plantLakeTable(subject, 'sankhya_tgfcab', ['nunota'])
  const bia = await memberOn(subject.hub, subject.companyId, BIA, 'developer')
  await send(subject, subject.ana)
  const project = `${subject.projects}/${subject.projectId}`
  function publish(person: Person, number: number) {
    return call(subject.hub, person, 'PUT', `${project}/published-version`, { number })
  }
  /** `notas` in the app's published data, made as the lake's task makes it: by the publisher. */
  async function planted() {
    const schema = `"${dataSchema(ProjectId.parse(subject.projectId))}"`
    const login = publishLogin(subject.companyId)
    const create = `create table ${schema}.notas (nunota int)`
    await queryAsLogin(subject.owner, login, subject.hub.config.appLoginKey, create)
  }
  async function grantNotas(person: Person) {
    const current = { kind: 'TABLES', tables: [tableId] }
    const to = { kind: 'PERSON', personId: person.id }
    const grants = grantsOf(subject.hub, subject.companyId)
    const set = await grants.lake(subject.ana, to, { ...NO_LAKE, current })
    assert.equal(set.statusCode, 204, set.body)
  }
  /** The looks at the app's catalog, counted from here on; `silent` gives none of them an answer. */
  function catalog(silent = false) {
    const ports = subject.hub.postgres.companyPostgres
    const read = ports.readApp.bind(ports)
    const mocked = t.mock.method(ports, 'readApp', (...args: Parameters<typeof read>) =>
      silent
        ? Promise.resolve({ kind: 'FAILED' as const, code: 'APP_DATA_UNAVAILABLE' as const })
        : read(...args),
    )
    return () => mocked.mock.callCount()
  }
  return { ...subject, bia, project, publish, planted, grantNotas, catalog }
}

test('a tabela que ficou no banco do app sem nenhuma versão declarar fecha a publicação a quem não a lê', async (t) => {
  const w = await world(t)
  await w.planted()
  const refused = await w.publish(w.bia, 1)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [403, 'APP_DATA_NOT_REACHED'])
  const hers = await w.publish(w.ana, 1)
  assert.equal(hers.statusCode, 200, hers.body)
})

test('quem lê a tabela publica a versão que volta a declará-la', async (t) => {
  const w = await world(t)
  await w.grantNotas(w.bia)
  const declaring = await send(w, w.ana, folder({ data: [NOTAS] }))
  assert.deepEqual(declaring.preview, { state: 'ready', number: 2 })
  // The Prévia moves on without the data: only the version being published names `notas`.
  await send(w, w.ana, folder({}, '#6b2fa3'))
  await w.planted()
  const published = await w.publish(w.bia, 2)
  assert.equal(published.statusCode, 200, published.body)
})

test('quem decide o pedido e lê tudo publica sem consultar o catálogo', async (t) => {
  const w = await world(t)
  const carla = await memberOn(
    w.hub,
    w.companyId,
    { name: 'Carla Dias', email: 'carla@example.test' },
    'member',
  )
  await w.planted()
  const asked = await post(w.hub, carla, `${w.project}/publish-request`, {
    number: 1,
    message: '',
  })
  assert.equal(asked.statusCode, 201, asked.body)
  const looks = w.catalog(true)
  const id = String(Object(asked.json()).request.id)
  const decided = await post(
    w.hub,
    w.ana,
    `/api/companies/${w.companyId}/requests/${id}/decision`,
    { decision: 'APPROVE' },
  )
  assert.equal(decided.statusCode, 200, decided.body)
  assert.equal(looks(), 0)
})

test('sem resposta do banco do app, quem não lê tudo não publica; quem lê tudo publica sem consultar', async (t) => {
  const w = await world(t)
  const looks = w.catalog(true)
  const refused = await w.publish(w.bia, 1)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [503, 'APP_DATABASE_UNAVAILABLE'])
  assert.equal(looks(), 1)
  const hers = await w.publish(w.ana, 1)
  assert.equal(hers.statusCode, 200, hers.body)
  assert.equal(looks(), 1, 'who reads every table asks no catalog')
})
