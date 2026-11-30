import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NO_LAKE } from '../access/test-grants.ts'
import { changeRoleOf, codeOf } from '../identity/test-library.ts'
import { answering } from './test-reassign.ts'
import { plantLakeTable } from './test-versions.ts'

test('passar o app: recusa quem não publica ou não alcança; aceito, grava a linha e o app volta a ler', async (t) => {
  const on = await answering(t)
  const { ana, bruno, carla, dora } = on
  async function refused(by: typeof ana, personId: string) {
    const answer = await on.pass(by, personId)
    return [answer.statusCode, codeOf(answer)]
  }
  await on.grants.set(ana, { kind: 'PERSON', personId: carla.id }, on.connectionId, {
    kind: 'READ',
  })
  assert.deepEqual(
    await refused(bruno, carla.id),
    [409, 'APP_PUBLISHER_NOT_IN_ROLE'],
    'Carla reaches the Matriz, but a member does not publish',
  )
  assert.deepEqual(
    await refused(bruno, dora.id),
    [409, 'APP_PUBLISHER_NOT_REACHED'],
    'Dora reaches nothing',
  )
  assert.deepEqual(await refused(bruno, 'pessoa-de-fora'), [404, 'MEMBER_NOT_FOUND'])
  assert.deepEqual(await refused(dora, dora.id), [404, 'NOT_FOUND'], 'who does not decide')
  assert.deepEqual(await on.lines('APP_REASSIGNED'), [])

  await on.grants.set(ana, { kind: 'PERSON', personId: dora.id }, on.connectionId, {
    kind: 'READ',
  })
  assert.equal((await on.pass(bruno, dora.id)).statusCode, 204)
  assert.equal((await on.pass(bruno, dora.id)).statusCode, 204, 'again changes nothing')
  assert.deepEqual(await on.lines('APP_REASSIGNED'), [
    {
      actor_id: bruno.id,
      subject_person_id: dora.id,
      detail: { projectId: on.projectId, from: ana.id },
    },
  ])
  assert.equal(await on.carlaReads(), 'OK')

  await on.hub.test.asOwner('delete from connectors.project_connection')
  assert.deepEqual(
    await refused(bruno, ana.id),
    [409, 'CONNECTOR_NOT_GRANTED'],
    'the Projeto lost the connection the app declares',
  )
  await on.hub.test.asOwner('update apps.app set published_version_id = null')
  assert.deepEqual(await refused(bruno, dora.id), [404, 'APP_NOT_PUBLISHED'])
})

test('rebaixado: quem publicou perde o papel que publica, o app para e o Projeto diz que ninguém responde', async (t) => {
  const on = await answering(t)
  const { ana, carla, dora } = on
  await on.grants.set(ana, { kind: 'PERSON', personId: dora.id }, on.connectionId, {
    kind: 'READ',
  })
  assert.equal((await on.pass(ana, dora.id)).statusCode, 204)
  assert.deepEqual(await on.view(ana), { unanswered: false, mayReassign: true })
  assert.deepEqual(
    await on.view(dora),
    { unanswered: false, mayReassign: false },
    'publishes, decides not',
  )
  assert.equal(await on.carlaReads(), 'OK')

  const demoted = await changeRoleOf(on.hub, ana, on.companyId, dora.id, 'member')
  assert.equal(demoted.statusCode, 200, demoted.body)
  assert.equal(await on.carlaReads(), 'NOT_GRANTED')
  assert.deepEqual(await on.view(ana), { unanswered: true, mayReassign: true })
  assert.deepEqual(await on.view(carla), { unanswered: true, mayReassign: false })

  assert.equal((await on.pass(ana, ana.id)).statusCode, 204)
  assert.deepEqual(await on.view(carla), { unanswered: false, mayReassign: false })
  assert.equal(await on.carlaReads(), 'OK')
})

/** Pedidos' published version also reads a lake table copied through the app's own Matriz. */
async function readingTheLake(on: Awaited<ReturnType<typeof answering>>) {
  const { tableId } = await plantLakeTable(on, 'sankhya_tgfcab', ['nunota'], on.connectionId)
  await on.hub.test.asOwner(
    `update apps.app_version set manifest = manifest || jsonb_build_object('data', $1::jsonb)`,
    [JSON.stringify([{ alias: 'notas', table: 'sankhya_tgfcab', columns: ['nunota'] }])],
  )
  return tableId
}

test('passar o app: quem tem a ligação mas não a tabela do lago que o app lê é recusado', async (t) => {
  const on = await answering(t)
  const { ana, bruno, dora } = on
  await readingTheLake(on)
  await on.grants.set(ana, { kind: 'PERSON', personId: dora.id }, on.connectionId, {
    kind: 'READ',
  })
  const answer = await on.pass(bruno, dora.id)
  assert.deepEqual([answer.statusCode, codeOf(answer)], [409, 'APP_PUBLISHER_NOT_REACHED'])
  assert.deepEqual(await on.lines('APP_REASSIGNED'), [])
})

test('passar o app: a tabela concedida basta, sem a consulta livre da ligação', async (t) => {
  const on = await answering(t)
  const { ana, bruno, dora } = on
  const tableId = await readingTheLake(on)
  const toDora = { kind: 'PERSON', personId: dora.id }
  await on.grants.set(ana, toDora, on.connectionId, { kind: 'TOOLS', operations: ['empresas'] })
  const granted = await on.grants.lake(ana, toDora, {
    ...NO_LAKE,
    current: { kind: 'TABLES', tables: [tableId] },
  })
  assert.equal(granted.statusCode, 204, granted.body)
  const answer = await on.pass(bruno, dora.id)
  assert.equal(answer.statusCode, 204, answer.body)
})
