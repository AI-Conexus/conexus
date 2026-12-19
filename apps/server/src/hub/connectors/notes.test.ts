import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import {
  CompanyId,
  ConnectionId,
  getConnection,
  PersonId,
  ProjectId,
  RunId,
} from '@conexus/hub-api'
import { BRUNO, call } from '../identity/test-hub.ts'
import { removeMemberOf } from '../identity/test-library.ts'
import { appCalls, CONNECTOR_CALLS_PER_TURN, sankhyaDoor } from './test-app-calls.ts'

const QUERY = 'SELECT COUNT(*) AS N FROM TSIEMP'

async function builderOn(...a: Parameters<typeof appCalls>) {
  const on = await appCalls(...a)
  const connectionId = ConnectionId.parse(await on.connect('Matriz'))
  const ids = {
    ...{ companyId: CompanyId.parse(on.companyId), projectId: ProjectId.parse(on.projectId) },
    personId: PersonId.parse(on.ana.id),
  }
  function who(run = randomUUID()) {
    return { connectionId, personId: PersonId.parse(on.ana.id), runId: RunId.parse(run) }
  }
  return { ...on, connectionId, ids, who, port: on.hub.connectors.builder }
}

test('guardar: roda a consulta uma vez pela porta e guarda o mapa, a consulta, a data, as linhas e quem, nunca uma linha', async (t) => {
  const on = await builderOn(t)
  const saved = await on.port.saveNote(on.ids, {
    ...on.who(),
    concept: 'Empresa',
    mapping: 'TSIEMP.CODEMP é o código da empresa',
    provingQuery: QUERY,
  })
  assert.equal(saved.kind, 'SAVED')
  const [row] = await on.hub.test.asOwner('select notes from connectors.connection')
  const note = Object(Object(row).notes).Empresa
  assert.deepEqual(Object.keys(note).sort(), [
    'approvedBy',
    'mapping',
    'provedAt',
    'provedRows',
    'provingQuery',
    'writtenBy',
  ])
  assert.equal(note.writtenBy, on.ana.id)
  assert.equal(note.approvedBy, on.ana.id)
  const answered = Object((await on.read({ operation: 'consultar', input: { sql: QUERY } })).json())
  for (const value of Object.values(Object(answered.value?.linhas?.[0] ?? {})))
    assert.ok(!JSON.stringify(note).includes(String(value)) || String(value).length < 3)
  assert.deepEqual(await on.port.notes(on.ids, on.connectionId), Object(row).notes)
  const logged = on.hub.lines.find((line) => line.message === 'CONNECTION_NOTE_SAVED')
  assert.deepEqual(Object.keys(logged?.fields ?? {}).sort(), [
    'approvedBy',
    'by',
    'connectionId',
    'rows',
  ])
})

test('guardar: no Builder o membro não grava, como no Assistente: NOT_IN_ROLE e o caderno fica vazio', async (t) => {
  const on = await builderOn(t)
  const carla = { ...on.who(), personId: PersonId.parse(on.carla.id) }
  const saved = await on.port.saveNote(on.ids, {
    ...carla,
    concept: 'Empresa',
    mapping: 'm',
    provingQuery: QUERY,
  })
  assert.deepEqual(saved, { kind: 'NOT_IN_ROLE', role: 'member', operation: 'consultar' })
  assert.deepEqual(
    await on.hub.test.asOwner("select 1 from connectors.connection where notes <> '{}'"),
    [],
  )
})

test('guardar: a consulta que a porta recusa recusa a anotação; o caderno cheio é NOTE_INVALID; a 51ª chamada da execução é recusada', async (t) => {
  const on = await builderOn(t)
  const refused = await on.port.saveNote(on.ids, {
    ...on.who(),
    concept: 'X',
    mapping: 'm',
    provingQuery: 'DELETE FROM TSIEMP',
  })
  assert.deepEqual(refused, {
    kind: 'REFUSED',
    native: { status: 400, code: 'INPUT_INVALID', message: 'sql: Invalid input', body: null },
  })
  assert.deepEqual(
    await on.hub.test.asOwner("select 1 from connectors.connection where notes <> '{}'"),
    [],
  )
  await on.hub.test.asOwner(
    "update connectors.connection set notes = jsonb_build_object('grande', repeat('a', 32700))",
  )
  const full = await on.port.saveNote(on.ids, {
    ...on.who(),
    concept: 'Y',
    mapping: 'm',
    provingQuery: QUERY,
  })
  assert.deepEqual(full, { kind: 'NOTE_INVALID' })
  const same = on.who()
  const results = []
  for (let n = 0; n < CONNECTOR_CALLS_PER_TURN + 1; n += 1)
    results.push(
      (await on.port.read(on.ids, { ...same, operation: 'empresas', input: { page: 0 } })).kind,
    )
  assert.equal(results.filter((kind) => kind === 'OK').length, CONNECTOR_CALLS_PER_TURN)
  assert.equal(results.at(-1), 'CALLS_SPENT')
})

test('guardar: a ligação desligada entre a prova e a gravação não responde SAVED: o modelo ouve NOT_GRANTED', async (t) => {
  const door = sankhyaDoor(t)
  const on = await builderOn(t, { through: door.through })
  const release = door.hold()
  const saving = on.port.saveNote(on.ids, {
    ...on.who(),
    concept: 'Empresa',
    mapping: 'm',
    provingQuery: QUERY,
  })
  await door.reached(1)
  await on.hub.test.asOwner('delete from connectors.connection')
  release()
  assert.deepEqual(await saving, { kind: 'NOT_GRANTED' })
})

test('note writer and approver left: the notebook keeps both names', async (t) => {
  const on = await builderOn(t)
  const personId = PersonId.parse(on.bruno.id)
  const saved = await on.port.saveNote(on.ids, {
    ...on.who(),
    personId,
    concept: 'Empresa',
    mapping: 'mapa Empresa',
    provingQuery: QUERY,
  })
  assert.equal(saved.kind, 'SAVED')
  const removed = await removeMemberOf(on.hub, on.ana, on.companyId, on.bruno.id)
  assert.equal(removed.statusCode, 200, removed.body)

  const route = `/api/companies/${on.companyId}/connections/${on.connectionId}`
  const response = await call(on.hub, on.ana, 'GET', route)
  assert.equal(response.statusCode, 200, response.body)
  const { notes } = getConnection.success.body.parse(response.json())
  const note = notes.find(({ concept }) => concept === 'Empresa')
  assert.ok(note)
  assert.deepEqual(
    [note.writtenBy, note.approval],
    [BRUNO.name, { kind: 'PERSON', name: BRUNO.name }],
  )
})

test('apagar: a dona tira só aquela anotação; o membro 404; a página da ligação mostra as anotações ao membro', async (t) => {
  const on = await builderOn(t)
  for (const concept of ['Empresa', 'Vendedor'])
    await on.port.saveNote(on.ids, {
      ...on.who(),
      concept,
      mapping: `mapa ${concept}`,
      provingQuery: QUERY,
    })
  const route = `/api/companies/${on.companyId}/connections/${on.connectionId}`
  assert.equal((await call(on.hub, on.carla, 'DELETE', `${route}/notes/Empresa`)).statusCode, 404)
  assert.equal((await call(on.hub, on.ana, 'DELETE', `${route}/notes/Empresa`)).statusCode, 204)
  assert.equal((await call(on.hub, on.ana, 'DELETE', `${route}/notes/Empresa`)).statusCode, 204)
  const page = await call(on.hub, on.carla, 'GET', route)
  assert.deepEqual(
    Object(page.json()).notes.map((n: { concept: string }) => n.concept),
    ['Vendedor'],
  )
  assert.equal(Object(page.json()).notes[0].writtenBy, 'Ana Lima')
})
