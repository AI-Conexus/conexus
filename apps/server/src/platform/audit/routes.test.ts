import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PAGE_SIZE } from '@conexus/contracts'
import { ANA_OWNER, BRUNO, CARLA, call, hubOn, personOn } from '../../testing/test-hub.ts'
import { codeOf, memberOn, plantCompany } from '../identity/test-library.ts'
import { entriesAt } from './test-admin-entries.ts'

const DAVI = { name: 'Davi Costa', email: 'davi@example.test' }
const EDU = { name: 'Edu Melo', email: 'edu@example.test' }

test('só o Dono lê o registro; os outros papéis e o dono de outra empresa recebem 404', async (t) => {
  const hub = await hubOn(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id)
  const bruno = await memberOn(hub, companyId, BRUNO, 'admin')
  const carla = await memberOn(hub, companyId, CARLA, 'developer')
  const davi = await memberOn(hub, companyId, DAVI, 'member')
  const edu = await personOn(hub, EDU)
  await plantCompany(hub.test, edu.id, 'Outra')
  assert.equal((await call(hub, ana, 'GET', entriesAt(companyId))).statusCode, 200)
  for (const other of [bruno, carla, davi, edu]) {
    const answer = await call(hub, other, 'GET', entriesAt(companyId))
    assert.deepEqual([answer.statusCode, codeOf(answer)], [404, 'NOT_FOUND'], answer.body)
  }
  const may = await call(hub, ana, 'GET', `/api/companies/${companyId}`)
  const mayNot = await call(hub, bruno, 'GET', `/api/companies/${companyId}`)
  assert.deepEqual(
    [Object(may.json()).may.readAdminEntries, Object(mayNot.json()).may.readAdminEntries],
    [true, false],
  )
})

test('o registro vem do mais novo, em páginas que não repetem, e a linha antiga não quebra a lista', async (t) => {
  const hub = await hubOn(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id)
  // Every line at the same hour: the page is cut by the hour and then the id.
  await hub.test.asOwner(
    `insert into audit.admin_entry
      (id, company_id, at, actor_id, actor_name, actor_kind, kind, subject_name, detail)
      select gen_random_uuid(), $1, '2026-01-01T00:00:00Z', $2, $3, 'MEMBER', 'INVITATION_CANCELED',
        null, jsonb_build_object('invitationId', 'x' || n)
      from generate_series(1, $4) n`,
    [companyId, ana.id, ANA_OWNER.name, PAGE_SIZE],
  )
  await hub.test.asOwner(
    `insert into audit.admin_entry
      (id, company_id, at, actor_id, actor_name, actor_kind, kind, subject_name, detail)
      values (gen_random_uuid(), $1, '2026-01-02T00:00:00Z', $2, $3, 'MEMBER', 'MEMBER_ROLE_CHANGED',
        null, '{"from":"admin"}')`,
    [companyId, ana.id, ANA_OWNER.name],
  )
  const first = Object((await call(hub, ana, 'GET', entriesAt(companyId))).json())
  assert.equal(first.entries.length, PAGE_SIZE)
  assert.deepEqual(
    [first.entries[0].entry, first.entries[0].actor.name, first.next.kind],
    [null, 'Ana Lima', 'MORE'],
  )
  const second = Object((await call(hub, ana, 'GET', entriesAt(companyId, first.next.page))).json())
  assert.deepEqual([second.entries.length, second.next], [1, { kind: 'END' }])
  const ids = [...first.entries, ...second.entries].map((one: { id: string }) => one.id)
  assert.equal(new Set(ids).size, PAGE_SIZE + 1)
  const torn = await call(hub, ana, 'GET', entriesAt(companyId, 'nao-e-pagina'))
  assert.deepEqual([torn.statusCode, codeOf(torn)], [400, 'REQUEST_MALFORMED'])
})

test('a decisão de um pedido de publicação gravada antes da saída do pedido continua no registro', async (t) => {
  const hub = await hubOn(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id)
  const bruno = await memberOn(hub, companyId, BRUNO, 'member')
  const detail = { projectId: 'a'.repeat(32), number: 2, decision: 'APPROVED' }
  await hub.test.asOwner(
    `insert into audit.admin_entry
       (id, company_id, at, actor_id, actor_name, actor_kind, kind, subject_person_id, subject_name, detail)
      values (gen_random_uuid(), $1, now(), $2, $3, 'MEMBER', 'PUBLISH_REQUEST_DECIDED', $4, $5, $6)`,
    [companyId, ana.id, ANA_OWNER.name, bruno.id, BRUNO.name, JSON.stringify(detail)],
  )
  const [line] = Object((await call(hub, ana, 'GET', entriesAt(companyId))).json()).entries
  assert.deepEqual(line.entry, {
    kind: 'PUBLISH_REQUEST_DECIDED',
    subjectPersonId: bruno.id,
    ...detail,
  })
})
