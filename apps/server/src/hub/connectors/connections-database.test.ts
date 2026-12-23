import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompanyId, ConnectionId, PersonId } from '@conexus/hub-api'
import { chooserAt } from '../access/test-principal.ts'
import { reseal } from './reseal.ts'
import { parseSealKeys } from '../../platform/seal.ts'
import { testSealKeyLine } from '../../platform/test-database.ts'
import { codeOf } from '../identity/test-library.ts'
import { call } from '../identity/test-hub.ts'
import { sealingWith } from './test-connections.ts'
import { databasesOn, fields, PASSWORD_SENTINEL } from './test-database-connections.ts'

test('ligar pela internet recusa um endereço que não é público, sem gravar nem criar nada', async (t) => {
  const { ana, cloudflare, link, rows } = await databasesOn(t)
  const cases: [Record<string, string>, string][] = [
    [{ host: '127.0.0.1' }, 'ADDRESS_NOT_PUBLIC'],
    [{ host: '10.0.0.5' }, 'ADDRESS_NOT_PUBLIC'],
    [{ host: '169.254.169.254' }, 'ADDRESS_NOT_PUBLIC'],
    [{ host: 'interno.exemplo.test' }, 'ADDRESS_NOT_PUBLIC'],
    [{ host: 'so6.exemplo.test' }, 'ADDRESS_NOT_IPV4'],
    [{ port: '5433' }, 'PORT_NOT_REACHABLE'],
    [{ host: 'db.exemplo.com:5432' }, 'ADDRESS_MALFORMED'],
    [{ host: 'db.exemplo.com/x' }, 'ADDRESS_MALFORMED'],
    [{ host: 'a,b' }, 'ADDRESS_MALFORMED'],
    [{ host: '2001:db8::1' }, 'ADDRESS_MALFORMED'],
  ]
  for (const [change, code] of cases) {
    const refused = await link(ana, { reach: 'DIRECT', credential: fields(change) })
    assert.deepEqual([refused.statusCode, codeOf(refused)], [422, code], JSON.stringify(change))
  }
  assert.deepEqual(await rows('select id from connectors.connection'), [])
  assert.equal(cloudflare.calls.length, 0)
})

test('pela ponte o endereço é o da empresa: localhost e 10.x são aceitos', async (t) => {
  const { ana, link } = await databasesOn(t)
  for (const [index, host] of ['10.0.0.5', 'localhost'].entries()) {
    const made = await link(ana, { name: `Banco ${index}`, credential: fields({ host }) })
    assert.equal(made.statusCode, 201, made.body)
  }
})

test('só dono ou administrador liga um banco; outra empresa não o encontra', async (t) => {
  const { bruno, carla, link, hub, linked, base } = await databasesOn(t)
  const member = await link(carla)
  assert.equal(member.statusCode, 404)
  assert.equal((await link(bruno)).statusCode, 201)
  const id = await linked({ name: 'Outro' })
  const elsewhere = base.replace(
    /companies\/[^/]+/,
    'companies/00000000-0000-4000-8000-000000000000',
  )
  const unknown = await call(hub, bruno, 'GET', `${elsewhere}/${id}/bridge-command`)
  assert.equal(unknown.statusCode, 404)
})

test('a senha fica selada com a ligação e nunca sai em resposta, log ou database_reach', async (t) => {
  const [old, current] = [testSealKeyLine('k1'), testSealKeyLine('k2')]
  const { hub, ana, linked, rows, base } = await databasesOn(t, sealingWith(old))
  const id = await linked()
  const listed = await call(hub, ana, 'GET', base)
  const detail = await call(hub, ana, 'GET', `${base}/${id}`)
  const reach = await rows('select * from connectors.database_reach')
  const said = [listed.body, detail.body, JSON.stringify(hub.lines), JSON.stringify(reach)].join()
  assert.equal(said.includes(PASSWORD_SENTINEL), false)
  assert.equal(said.includes('secret-'), false)
  const [row] = await rows('select sealed, key_id from connectors.connection where id = $1', [id])
  assert.ok(Object(row).sealed.length > 0)
  const newKeys = parseSealKeys([old, current].join('\n'))
  const resealed = await reseal({ database: hub.test.database, sealKeys: newKeys })
  assert.deepEqual(resealed, { moved: 1, refused: 0 })
})

test('uma ligação de banco não oferece ferramenta ao assistente nem ao construtor', async (t) => {
  const { hub, ana, companyId, linked, rows } = await databasesOn(t)
  const id = ConnectionId.parse(await linked())
  // As after a first discovery: offered connections are the ACTIVE ones.
  await rows(`update connectors.connection set state = 'ACTIVE' where id = $1`, [id])
  const place = {
    companyId: CompanyId.parse(companyId),
    personId: PersonId.parse(ana.id),
    place: { kind: 'COMPANY' as const },
  }
  assert.deepEqual(await hub.connectors.assistant.connections(chooserAt(place, [id])), [])
  await hub.access.viewOf(chooserAt(place, [id]))
  assert.equal(
    hub.errors.some((line) => line.message === 'DATA_CONNECTOR_UNKNOWN'),
    false,
  )
})

test('o catálogo traz o PostgreSQL ao lado dos conectores, nas duas línguas', async (t) => {
  const { hub, ana, base } = await databasesOn(t)
  const listed = await call(hub, ana, 'GET', base)
  const postgres = Object(listed.json()).connectors.find(
    (entry: { id: string }) => entry.id === 'postgresql',
  )
  assert.deepEqual(postgres.database, { defaultPort: 5432 })
  assert.deepEqual(
    [postgres.category.en, postgres.category['pt-BR']],
    ['Database', 'Banco de dados'],
  )
  assert.equal(postgres.fields.length, 5)
})
