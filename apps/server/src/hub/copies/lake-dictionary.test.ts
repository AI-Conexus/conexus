import assert from 'node:assert/strict'
import { test } from 'node:test'
import { linkSankhya, testOf } from '../../modules/connectors/test-connections.ts'
import { SANKHYA_DISCOVERY, SANKHYA_GROUPS } from '../../modules/connectors/test-copy-source.ts'
import { codeOf } from '../../platform/identity/test-library.ts'
import { personOn, post } from '../../testing/test-hub.ts'
import { DAILY, lakeCopyOn, NOTAS } from './test-lake-copy.ts'

function modeText(mode: { kind: string; column?: string; registry?: boolean }): string {
  if (mode.kind === 'FULL') return 'FULL'
  return `${mode.kind} ${mode.column}${mode.registry === true ? ' registry' : ''}`
}

function columnCount(table: { dictionary: { kind: string; columns?: number } }) {
  return table.dictionary.columns ?? null
}

test('a lista da ligação: as tabelas do kit, nada marcado, com o nome sugerido e o dicionário', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked('Matriz')
  const unread = on.viewOf(await on.get(connection))
  assert.deepEqual(unread.dictionary, { readAt: null, reading: false })
  assert.ok(unread.tables.every((table) => table.dictionary.kind === 'UNANSWERED'))
  const view = await on.readDictionary(connection)
  assert.ok(view.dictionary?.readAt)
  assert.deepEqual(
    unread.tables.map(({ label, description }) => [label, description]),
    view.tables.map(({ label, description }) => [label, description]),
    'before the first reading the kit label and description are there',
  )
  assert.deepEqual(view.lake, { kind: 'READY' })
  assert.equal(view.interval, null)
  assert.equal(view.startDate, null)
  assert.equal(view.lastRun, null)
  assert.equal(view.tables.length, SANKHYA_DISCOVERY.length)
  for (const table of view.tables) {
    const expected = SANKHYA_DISCOVERY.find((each) => each.source === table.source)
    assert.ok(expected !== undefined, table.source)
    assert.deepEqual(table.copy, { kind: 'UNMARKED', suggested: `sankhya__${expected.name}` })
    assert.equal(table.limited, expected.limited, `${table.source} limited`)
    assert.equal(columnCount(table), expected.columns, `${table.source} columns`)
    assert.ok(table.description !== null, `${table.source} description`)
    assert.ok(SANKHYA_GROUPS.has(table.group), `${table.source} group`)
  }

  on.fake.switches.notJson = true
  assert.deepEqual(await on.readDictionary(connection), view, 'a reading that fails keeps what was')
  on.fake.switches.notJson = false

  const stranger = await personOn(on.hub, { name: 'Fora', email: 'fora@example.test' })
  const outside = await on.get(connection, stranger)
  assert.deepEqual([outside.statusCode, codeOf(outside)], [404, 'NOT_FOUND'])
  const unknown = await on.get('00000000-0000-4000-8000-000000000001')
  assert.deepEqual([unknown.statusCode, codeOf(unknown)], [404, 'NOT_FOUND'])
  const bia = await on.member('Bia', 'member')
  assert.equal((await on.get(connection, bia)).statusCode, 200, 'every member reads the list')
})

test('abrir a lista não chama o Sankhya: com ele fora do ar, é a guardada', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  const read = await on.readDictionary(connection)
  const logins = on.fake.loginAttempts()
  await on.served.close()

  assert.deepEqual(on.viewOf(await on.get(connection)), read)
  assert.deepEqual(await on.readDictionary(connection), read)
  assert.equal(on.fake.loginAttempts(), logins)
})

test('com o login recusado, abrir a lista não pede login; Atualizar lista pede um só', async (t) => {
  const on = await lakeCopyOn(t)
  const refused = { ...on.fake.credential, clientSecret: 'um-segredo-errado' }
  const made = await linkSankhya(on.hub, on.ana, on.base, refused, undefined, 'Matriz')
  assert.equal(made.statusCode, 201, made.body)
  const connection = String(Object(made.json()).connection.id)
  await on.get(connection)
  assert.equal(on.fake.loginAttempts(), 0)

  const view = await on.readDictionary(connection)
  assert.ok(view.tables.every((table) => table.dictionary.kind === 'UNANSWERED'))
  await on.readDictionary(connection)
  assert.equal(on.fake.loginAttempts(), 1)
})

test('a lista da ligação é a descoberta: cada tabela, origem, modo e coluna da lista de todos', async (t) => {
  const on = await lakeCopyOn(t)
  const view = await on.readDictionary(await on.linked())
  assert.deepEqual(
    view.tables.map((table) => ({
      name: table.copy.kind === 'UNMARKED' ? table.copy.suggested : '',
      source: table.source,
      mode: modeText(table.mode),
      limited: table.limited,
      columns: columnCount(table),
    })),
    SANKHYA_DISCOVERY.map((each) => ({
      name: `sankhya__${each.name}`,
      source: each.source,
      mode: each.mode.startsWith('WINDOW') ? each.mode.split(' ').slice(0, 2).join(' ') : each.mode,
      limited: each.limited,
      columns: each.columns,
    })),
  )
})

test('um Testar que funciona lê a lista, e a rodada a atualiza: ninguém pede', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  const tested = await testOf(on.hub, on.ana, on.base, connection)
  assert.equal(tested.statusCode, 200, tested.body)
  await on.hub.connectors.copies.idle()
  const first = on.viewOf(await on.get(connection)).dictionary?.readAt
  assert.ok(first)

  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await on.hub.lakeRuns.idle()
  const after = on.viewOf(await on.get(connection)).dictionary?.readAt
  assert.ok(after !== undefined && after !== null && after > first, `${after} after ${first}`)
})

test('Atualizar lista responde na hora, diz que está lendo, e só quem gerencia cópias pede', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  const list = `${on.base}/${connection}/lake-tables`
  const bia = await on.member('Bia', 'member')
  const refused = await post(on.hub, bia, `${list}/refresh`, {})
  assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'])

  on.fake.switches.delayMilliseconds = 500
  const asked = await post(on.hub, on.ana, `${list}/refresh`, {})
  assert.equal(asked.statusCode, 202, asked.body)
  assert.deepEqual(on.viewOf(await on.get(connection)).dictionary, { readAt: null, reading: true })
  await on.hub.connectors.copies.idle()
  const read = on.viewOf(await on.get(connection)).dictionary
  assert.equal(read?.reading, false)
  assert.ok(read?.readAt)
})

// slow: each call to the source is held 300 ms, so the reading outlasts a call's deadline of 1 s.
test('um Testar durante a leitura do dicionário responde: passa entre duas chamadas dela', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  on.fake.switches.delayMilliseconds = 300
  const list = `${on.base}/${connection}/lake-tables`
  assert.equal((await post(on.hub, on.ana, `${list}/refresh`, {})).statusCode, 202)

  const tested = await testOf(on.hub, on.ana, on.base, connection)
  assert.equal(Object(tested.json()).result, 'WORKING')
  assert.equal(on.viewOf(await on.get(connection)).dictionary?.reading, true)
  await on.hub.connectors.copies.idle()
})
