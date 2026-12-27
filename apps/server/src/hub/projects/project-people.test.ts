import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FAILURES } from '@conexus/contracts'
import { changeRoleOf, codeOf, removeMemberOf } from '../../platform/identity/test-library.ts'
import type { Person } from '../../testing/test-hub.ts'
import { call, post } from '../../testing/test-hub.ts'
import { projectPeople } from './test-project-people.ts'

type World = Awaited<ReturnType<typeof projectPeople>>

async function namesListed(w: World, person: Person) {
  const read = await call(w.hub, person, 'GET', w.projects)
  assert.equal(read.statusCode, 200, read.body)
  return Object(read.json()).projects.map((each: { name: string }) => each.name)
}

async function opens(w: World, person: Person) {
  return (await call(w.hub, person, 'GET', w.vendas)).statusCode
}

test('criador vê, outro Dev não', async (t) => {
  const w = await projectPeople(t)
  assert.deepEqual(await namesListed(w, w.dora), ['Vendas'])
  assert.equal(await opens(w, w.dora), 200)
  assert.deepEqual(await namesListed(w, w.bia), [])
  const refused = await call(w.hub, w.bia, 'GET', w.vendas)
  assert.equal(refused.statusCode, 404)
  assert.equal(codeOf(refused), 'NOT_FOUND')
})

test('dono e admin sem linha', async (t) => {
  const w = await projectPeople(t)
  for (const person of [w.ana, w.rui]) {
    assert.deepEqual(await namesListed(w, person), ['Vendas'])
    assert.equal(await opens(w, person), 200)
  }
  assert.deepEqual(
    await w.hub.test.asOwner(
      'select person_id, creator from projects.project_member order by granted_at',
    ),
    [{ person_id: w.dora.id, creator: true }],
  )
})

test('compartilhar e tirar', async (t) => {
  const w = await projectPeople(t)
  const listed = await call(w.hub, w.dora, 'GET', w.people)
  assert.equal(listed.statusCode, 200, listed.body)
  assert.deepEqual(Object(listed.json()), {
    people: [
      {
        personId: w.dora.id,
        name: 'Dora Neves',
        email: 'dora@example.test',
        creator: true,
        mayRemove: false,
      },
    ],
    mayShare: true,
    mayShareWith: [
      { personId: w.ana.id, name: 'Ana Lima', email: 'ana@example.test' },
      { personId: w.bia.id, name: 'Bia Lopes', email: 'bia@example.test' },
      { personId: w.rui.id, name: 'Rui Prado', email: 'rui@example.test' },
    ],
  })
  assert.equal((await w.share(w.dora, w.bia)).statusCode, 204)
  assert.equal((await w.share(w.dora, w.bia)).statusCode, 204, 'a repeat answers as the first')
  assert.deepEqual(await namesListed(w, w.bia), ['Vendas'])
  assert.equal(await opens(w, w.bia), 200)
  const versions = await call(w.hub, w.bia, 'GET', `${w.vendas}/versions`)
  assert.equal(versions.statusCode, 200, versions.body)
  const seen = Object((await call(w.hub, w.bia, 'GET', w.people)).json())
  assert.deepEqual(seen.mayShareWith, [], 'who was given it does not give it')

  // Bia, given Vendas, does not give it to another developer: the same not-found as an action she
  // cannot take.
  const other = await w.share(w.bia, w.ana)
  assert.equal(other.statusCode, 404)
  assert.equal(codeOf(other), 'NOT_FOUND')

  assert.equal((await w.unshare(w.rui, w.bia)).statusCode, 204)
  assert.equal(await opens(w, w.bia), 404)
  assert.equal((await w.share(w.rui, w.bia)).statusCode, 204)
  assert.equal(await opens(w, w.bia), 200)
  assert.equal((await w.unshare(w.dora, w.bia)).statusCode, 204)
  assert.equal((await w.unshare(w.dora, w.bia)).statusCode, 204, 'a repeat answers as the first')
  assert.equal(await opens(w, w.bia), 404)
})

async function mayRemoveOf(w: World, viewer: Person) {
  const read = await call(w.hub, viewer, 'GET', w.people)
  assert.equal(read.statusCode, 200, read.body)
  const seen = Object(read.json())
  const rows = seen.people.map((one: { personId: string; mayRemove: boolean }) => [
    one.personId,
    one.mayRemove,
  ])
  return {
    rows: Object.fromEntries(rows),
    mayShare: seen.mayShare,
    mayShareWith: seen.mayShareWith,
  }
}

// #1659: the screen reads `mayShare`, since an empty `mayShareWith` also means everyone is in.
test('todos dentro: quem compartilha ainda tira, e cada linha diz o que tirar admite', async (t) => {
  const w = await projectPeople(t)
  for (const person of [w.bia, w.ana, w.rui]) {
    assert.equal((await w.share(w.dora, person)).statusCode, 204)
  }
  const dora = await mayRemoveOf(w, w.dora)
  assert.deepEqual(dora.mayShareWith, [], 'nobody who builds is left to share with')
  assert.deepEqual(dora.rows, {
    [w.dora.id]: false,
    [w.bia.id]: true,
    [w.ana.id]: true,
    [w.rui.id]: true,
  })
  const ana = await mayRemoveOf(w, w.ana)
  const rui = await mayRemoveOf(w, w.rui)
  assert.deepEqual([dora.mayShare, ana.mayShare, rui.mayShare], [true, true, true])
  assert.equal(ana.rows[w.dora.id], true, 'an owner takes out who created it')
  const bia = await mayRemoveOf(w, w.bia)
  assert.deepEqual(Object.values(bia.rows), [false, false, false, false])
  assert.equal(bia.mayShare, false)
  const removal = await w.unshare(w.bia, w.ana)
  assert.deepEqual([removal.statusCode, codeOf(removal)], [404, 'NOT_FOUND'])
  assert.equal(Object.keys((await mayRemoveOf(w, w.dora)).rows).length, 4, 'Ana stays in')
  assert.equal((await w.unshare(w.dora, w.bia)).statusCode, 204)
  assert.equal((await w.unshare(w.ana, w.dora)).statusCode, 204)
})

test('Membro recusado', async (t) => {
  const w = await projectPeople(t)
  const refused = await w.share(w.dora, w.caio)
  assert.equal(refused.statusCode, 409, refused.body)
  const problem = Object(refused.json())
  assert.equal(problem.code, 'PROJECT_PERSON_NOT_BUILDER')
  assert.equal(
    `${problem.title} ${FAILURES.PROJECT_PERSON_NOT_BUILDER.action}`,
    'Essa pessoa não constrói apps. Mude o papel dela em Pessoas para compartilhar.',
  )
  const listed = Object((await call(w.hub, w.dora, 'GET', w.people)).json())
  assert.equal(
    listed.mayShareWith.some((one: { personId: string }) => one.personId === w.caio.id),
    false,
  )
  assert.equal((await call(w.hub, w.dora, 'PUT', `${w.people}/outsider`)).statusCode, 404)
})

test('criador fica', async (t) => {
  const w = await projectPeople(t)
  assert.equal((await w.share(w.dora, w.bia)).statusCode, 204)
  const refused = await w.unshare(w.bia, w.dora)
  assert.equal(refused.statusCode, 404)
  assert.equal(codeOf(refused), 'NOT_FOUND')
  assert.equal(await opens(w, w.dora), 200)
  const herself = await w.unshare(w.dora, w.dora)
  assert.deepEqual([herself.statusCode, codeOf(herself)], [404, 'NOT_FOUND'], 'nor Dora herself')
  assert.equal(await opens(w, w.dora), 200)
  assert.equal((await w.unshare(w.ana, w.dora)).statusCode, 204)
  assert.equal(await opens(w, w.dora), 404)
})

test('Membro fora', async (t) => {
  const w = await projectPeople(t)
  const answers = await Promise.all([
    post(w.hub, w.caio, w.projects, { name: 'Caixa' }),
    call(w.hub, w.caio, 'GET', w.projects),
    call(w.hub, w.caio, 'GET', w.vendas),
  ])
  assert.deepEqual(
    answers.map((answer) => answer.statusCode),
    [404, 404, 404],
  )
  const base = `/api/companies/${w.companyId}`
  for (const path of [`${base}/model-accounts`, `${base}/notifications`]) {
    const kept = await call(w.hub, w.caio, 'GET', path)
    assert.equal(kept.statusCode, 200, `${path}: ${kept.body}`)
  }
})

test('rebaixada', async (t) => {
  const w = await projectPeople(t)
  const demoted = await changeRoleOf(w.hub, w.ana, w.companyId, w.dora.id, 'member')
  assert.equal(demoted.statusCode, 200, demoted.body)
  assert.equal(await opens(w, w.dora), 404)
  // Doors a member's role passes: her row, still there, lets her in through none of them.
  for (const door of ['connections', 'access']) {
    const asked = await call(w.hub, w.dora, 'GET', `${w.vendas}/${door}`)
    assert.equal(asked.statusCode, 404, `${door}: ${asked.body}`)
  }
  const promoted = await changeRoleOf(w.hub, w.ana, w.companyId, w.dora.id, 'developer')
  assert.equal(promoted.statusCode, 200, promoted.body)
  assert.equal(await opens(w, w.dora), 200)
})

test('sai e volta', async (t) => {
  const w = await projectPeople(t)
  assert.equal((await w.share(w.dora, w.bia)).statusCode, 204)
  const removed = await removeMemberOf(w.hub, w.ana, w.companyId, w.bia.id)
  assert.equal(removed.statusCode, 200, removed.body)
  // Back in the company as a developer again, as an accepted invitation writes the membership.
  await w.hub.test.asOwner(
    `insert into auth.member (id, company_id, user_id, role, created_at)
      values (gen_random_uuid()::text, $1, $2, 'developer', now())`,
    [w.companyId, w.bia.id],
  )
  assert.deepEqual(await namesListed(w, w.bia), [])
  assert.equal(await opens(w, w.bia), 404)
})

test('Projeto antigo', async (t) => {
  const w = await projectPeople(t)
  await w.hub.test.asOwner('delete from projects.project_member')
  for (const person of [w.dora, w.bia]) assert.equal(await opens(w, person), 404)
  for (const person of [w.ana, w.rui]) assert.equal(await opens(w, person), 200)
  const listed = Object((await call(w.hub, w.ana, 'GET', w.people)).json())
  assert.deepEqual(listed.people, [])
})
