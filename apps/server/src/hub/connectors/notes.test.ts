import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { CompanyId, ConnectionId, getConnection, PersonId, ProjectId } from '@conexus/contracts'
import { chooserAt } from '../../modules/access/test-principal.ts'
import { removeMemberOf } from '../../platform/identity/test-library.ts'
import { BRUNO, call } from '../../testing/test-hub.ts'
import { TurnKey } from './public.ts'
import { appCalls, sankhyaDoor } from './test-app-calls.ts'

const QUERY = 'SELECT COUNT(*) AS N FROM TSIEMP'

async function notingOn(...a: Parameters<typeof appCalls>) {
  const on = await appCalls(...a)
  const connectionId = ConnectionId.parse(await on.connect('Matriz'))
  const port = on.hub.connectors.assistant
  function scopeOf(person: { id: string }) {
    const companyId = CompanyId.parse(on.companyId)
    const place = { kind: 'PROJECT', projectId: ProjectId.parse(on.projectId) } as const
    return chooserAt({ companyId, personId: PersonId.parse(person.id), place }, [connectionId])
  }
  function save(person: { id: string }, concept: string, mapping: string) {
    const turn = TurnKey.parse(randomUUID())
    const note = { concept, mapping, provingQuery: QUERY }
    return port.saveNote(scopeOf(person), { connectionId, turn, ...note })
  }
  return { ...on, connectionId, port, scopeOf, save }
}

test('guardar: roda a consulta uma vez pela porta e guarda o mapa, a consulta, a data, as linhas e quem, nunca uma linha', async (t) => {
  const on = await notingOn(t)
  const saved = await on.save(on.ana, 'Empresa', 'TSIEMP.CODEMP é o código da empresa')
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
  assert.deepEqual(await on.port.notes(on.scopeOf(on.ana), on.connectionId), Object(row).notes)
  const logged = on.hub.lines.find((line) => line.message === 'CONNECTION_NOTE_SAVED')
  assert.deepEqual(Object.keys(logged?.fields ?? {}).sort(), [
    'approvedBy',
    'by',
    'connectionId',
    'rows',
  ])
})

test('guardar: a ligação desligada entre a prova e a gravação não responde SAVED: o modelo ouve NOT_GRANTED', async (t) => {
  const door = sankhyaDoor(t)
  const on = await notingOn(t, { through: door.through })
  const release = door.hold()
  const saving = on.save(on.ana, 'Empresa', 'm')
  await door.reached(1)
  await on.hub.test.asOwner('delete from connectors.connection')
  release()
  assert.deepEqual(await saving, { kind: 'NOT_GRANTED' })
})

test('note writer and approver left: the notebook keeps both names', async (t) => {
  const on = await notingOn(t)
  const saved = await on.save(on.bruno, 'Empresa', 'mapa Empresa')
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
  const on = await notingOn(t)
  for (const concept of ['Empresa', 'Vendedor']) await on.save(on.ana, concept, `mapa ${concept}`)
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
