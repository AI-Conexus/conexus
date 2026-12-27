import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { answering } from '../../hub/apps/test-answering.ts'
import { appCalls } from '../../hub/connectors/test-app-calls.ts'
import { codeOf, memberOn, removeMemberOf } from '../../platform/identity/test-library.ts'
import { groupsOf } from '../../platform/identity/test-teams.ts'
import { grantsOf, NO_LAKE, OTHER_READ, READ, usesOn, WRITE } from './test-grants.ts'

async function companyOn(t: TestContext) {
  const on = await appCalls(t)
  const connectionId = await on.connect('Matriz')
  const grants = grantsOf(on.hub, on.companyId)
  const groups = groupsOf(on.hub, on.companyId)
  function carlaUses() {
    return usesOn(on.hub, {
      companyId: on.companyId,
      connectionId,
      person: on.carla,
      role: 'member',
    })
  }
  return { ...on, connectionId, grants, groups, carlaUses }
}

const CARLA_NOTHING = { [READ]: false, [OTHER_READ]: false, [WRITE]: false }
const READS_ONLY = { [READ]: true, [OTHER_READ]: true, [WRITE]: false }
const EVERY = { [READ]: true, [OTHER_READ]: true, [WRITE]: true }

test('o grupo dá e sair do grupo tira, na próxima chamada', async (t) => {
  const on = await companyOn(t)
  const compras = await on.groups.made(on.ana, 'Compras')
  await on.grants.set(on.ana, { kind: 'TEAM', teamId: compras }, on.connectionId, { kind: 'READ' })
  assert.deepEqual(await on.carlaUses(), CARLA_NOTHING, 'out of the group, nothing')
  assert.equal((await on.groups.add(on.ana, compras, on.carla.id)).statusCode, 200)
  assert.deepEqual(await on.carlaUses(), READS_ONLY)
  assert.equal((await on.groups.take(on.ana, compras, on.carla.id)).statusCode, 200)
  assert.deepEqual(await on.carlaUses(), CARLA_NOTHING)
})

test('a empresa toda vale também para quem entra depois', async (t) => {
  const on = await companyOn(t)
  await on.grants.set(on.ana, { kind: 'COMPANY' }, on.connectionId, { kind: 'READ' })
  const rita = await memberOn(
    on.hub,
    on.companyId,
    { name: 'Rita Lima', email: 'rita@example.test' },
    'member',
  )
  const at = { companyId: on.companyId, connectionId: on.connectionId }
  assert.deepEqual(await usesOn(on.hub, { ...at, person: rita, role: 'member' }), READS_ONLY)
})

test('lê abre as leituras e não as escritas; lê e escreve abre as duas', async (t) => {
  const on = await companyOn(t)
  const carla = { kind: 'PERSON', personId: on.carla.id }
  await on.grants.set(on.ana, carla, on.connectionId, { kind: 'READ' })
  assert.deepEqual(await on.carlaUses(), READS_ONLY)
  await on.grants.set(on.ana, carla, on.connectionId, { kind: 'WRITE' })
  assert.deepEqual(await on.carlaUses(), EVERY)
})

test('só as ferramentas marcadas abrem; as outras da ligação seguem fechadas', async (t) => {
  const on = await companyOn(t)
  const carla = { kind: 'PERSON', personId: on.carla.id }
  await on.grants.set(on.ana, carla, on.connectionId, { kind: 'TOOLS', operations: [READ] })
  assert.deepEqual(await on.carlaUses(), { [READ]: true, [OTHER_READ]: false, [WRITE]: false })
  await on.grants.set(on.ana, carla, on.connectionId, { kind: 'TOOLS', operations: [WRITE] })
  assert.deepEqual(await on.carlaUses(), { [READ]: false, [OTHER_READ]: false, [WRITE]: true })
})

test('tirar um modelo do Ouro não deixa linha, mesmo ela não guardando a camada', async (t) => {
  const on = await companyOn(t)
  const carla = { kind: 'PERSON', personId: on.carla.id }
  const model = randomUUID()
  await on.hub.test.asOwner(
    `insert into treatment.model (id, company_id, name, description, created_by, created_at)
     values ($1, $2, 'vendas', '', $3, now())`,
    [model, on.companyId, on.ana.id],
  )
  async function rows() {
    const found = await on.hub.test.asOwner(
      'select 1 from access.data_grant where treatment_model_id = $1',
      [model],
    )
    return found.length
  }
  const given = await on.grants.lake(on.ana, carla, { gold: { kind: 'MODELS', models: [model] } })
  assert.equal(given.statusCode, 204, given.body)
  assert.equal(await rows(), 1)
  const taken = await on.grants.lake(on.ana, carla, { gold: { kind: 'NONE' } })
  assert.equal(taken.statusCode, 204, taken.body)
  assert.equal(await rows(), 0, 'the model is still given')
})

test('vence o maior: dois grupos somam, e nada nega', async (t) => {
  const on = await companyOn(t)
  const compras = await on.groups.made(on.ana, 'Compras')
  const financeiro = await on.groups.made(on.ana, 'Financeiro')
  for (const team of [compras, financeiro])
    assert.equal((await on.groups.add(on.ana, team, on.carla.id)).statusCode, 200)
  await on.grants.set(on.ana, { kind: 'TEAM', teamId: compras }, on.connectionId, { kind: 'READ' })
  await on.grants.set(on.ana, { kind: 'TEAM', teamId: financeiro }, on.connectionId, {
    kind: 'WRITE',
  })
  await on.grants.set(on.ana, { kind: 'COMPANY' }, on.connectionId, {
    kind: 'TOOLS',
    operations: [READ],
  })
  assert.deepEqual(await on.carlaUses(), EVERY)
})

test('troca inteira: ferramentas por lê deixa só a linha da ligação; uma falha no meio não deixa as duas', async (t) => {
  const on = await companyOn(t)
  const carla = { kind: 'PERSON', personId: on.carla.id }
  const tools = { kind: 'TOOLS', operations: [OTHER_READ, READ] }
  await on.grants.set(on.ana, carla, on.connectionId, tools)
  // The record's line fails after the rows changed: the rows go back with it.
  await on.hub.test.asOwner(
    `create function audit.refuse_line() returns trigger language plpgsql as
      $$ begin raise exception 'refused'; end $$`,
  )
  await on.hub.test.asOwner(
    `create trigger refuse_line before insert on audit.admin_entry
      for each row execute function audit.refuse_line()`,
  )
  const failed = await on.grants.connection(on.ana, carla, on.connectionId, { kind: 'READ' })
  assert.equal(failed.statusCode, 500, failed.body)
  const kept = await on.hub.test.asOwner('select on_kind, operation_id from access.data_grant')
  assert.deepEqual(
    kept.map((row) => [row.on_kind, row.operation_id]).sort(),
    [
      ['TOOL', OTHER_READ],
      ['TOOL', READ],
    ],
    'nothing of the change stays',
  )
  await on.hub.test.asOwner('drop trigger refuse_line on audit.admin_entry')
  await on.grants.set(on.ana, carla, on.connectionId, { kind: 'READ' })
  const rows = await on.hub.test.asOwner('select on_kind, level from access.data_grant')
  assert.deepEqual(
    rows.map((row) => [row.on_kind, row.level]),
    [['CONNECTION', 'READ']],
  )
  const answer = await on.grants.list(on.ana)
  assert.deepEqual(Object(answer.json()).targets, [
    {
      to: carla,
      connections: [{ connectionId: on.connectionId, access: { kind: 'READ' } }],
      lake: NO_LAKE,
    },
  ])
})

test('recusas: o mesmo duas vezes, ferramenta fora do kit, alvo e dado que saíram, quem não administra', async (t) => {
  const on = await companyOn(t)
  const carla = { kind: 'PERSON', personId: on.carla.id }
  await on.grants.set(on.ana, carla, on.connectionId, { kind: 'READ' })
  await on.grants.set(on.ana, carla, on.connectionId, { kind: 'READ' })
  const lines = await on.hub.test.asOwner(
    `select detail from audit.admin_entry where kind = 'DATA_GRANT_SET'`,
  )
  assert.equal(lines.length, 1, 'the same body twice leaves one line')
  assert.deepEqual(Object(lines[0]).detail, {
    to: carla,
    on: {
      kind: 'CONNECTION',
      connectionId: on.connectionId,
      access: { kind: 'READ' },
      previous: { kind: 'NONE' },
    },
  })

  const outside = await on.grants.connection(on.ana, carla, on.connectionId, {
    kind: 'TOOLS',
    operations: ['naoExiste'],
  })
  assert.deepEqual([outside.statusCode, codeOf(outside)], [400, 'REQUEST_MALFORMED'])

  const compras = await on.groups.made(on.ana, 'Compras')
  assert.equal((await on.groups.remove(on.ana, compras)).statusCode, 200)
  const gone = await on.grants.connection(
    on.ana,
    { kind: 'TEAM', teamId: compras },
    on.connectionId,
    { kind: 'READ' },
  )
  assert.deepEqual([gone.statusCode, codeOf(gone)], [404, 'DATA_GRANT_TARGET_GONE'])

  const stranger = { kind: 'PERSON', personId: 'pessoa-de-fora' }
  const outsider = await on.grants.connection(on.ana, stranger, on.connectionId, { kind: 'READ' })
  assert.deepEqual([outsider.statusCode, codeOf(outsider)], [404, 'DATA_GRANT_TARGET_GONE'])

  const unknown = '00000000-0000-4000-8000-000000000001'
  const noConnection = await on.grants.connection(on.ana, carla, unknown, { kind: 'READ' })
  assert.deepEqual(
    [noConnection.statusCode, codeOf(noConnection)],
    [404, 'DATA_GRANT_RESOURCE_GONE'],
  )
  const noTable = await on.grants.lake(on.ana, carla, {
    ...NO_LAKE,
    bronze: { kind: 'TABLES', tables: [unknown] },
  })
  assert.deepEqual([noTable.statusCode, codeOf(noTable)], [404, 'DATA_GRANT_RESOURCE_GONE'])

  const dora = await memberOn(
    on.hub,
    on.companyId,
    { name: 'Dora Reis', email: 'dora@example.test' },
    'developer',
  )
  for (const person of [dora, on.carla]) {
    const set = await on.grants.connection(person, carla, on.connectionId, { kind: 'WRITE' })
    assert.deepEqual([set.statusCode, codeOf(set)], [404, 'NOT_FOUND'])
    const listed = await on.grants.list(person)
    assert.deepEqual([listed.statusCode, codeOf(listed)], [404, 'NOT_FOUND'])
  }
})

test('cascatas: sair da empresa, apagar o grupo e apagar a ligação levam os acessos, sem linha própria', async (t) => {
  const on = await companyOn(t)
  const compras = await on.groups.made(on.ana, 'Compras')
  await on.grants.set(on.ana, { kind: 'TEAM', teamId: compras }, on.connectionId, { kind: 'READ' })
  await on.grants.set(on.ana, { kind: 'PERSON', personId: on.carla.id }, on.connectionId, {
    kind: 'READ',
  })
  const filial = await on.connect('Filial', false)
  await on.grants.set(on.ana, { kind: 'COMPANY' }, filial, { kind: 'WRITE' })
  async function count() {
    return (await on.hub.test.asOwner('select count(*)::int as n from access.data_grant'))[0]?.n
  }
  assert.equal(await count(), 3)
  const linesBefore = await on.hub.test.asOwner(
    `select count(*)::int as n from audit.admin_entry where kind = 'DATA_GRANT_SET'`,
  )

  assert.equal((await on.groups.remove(on.ana, compras)).statusCode, 200)
  assert.equal(await count(), 2, 'the group leaves with its grants')
  await on.hub.test.asOwner('delete from auth.member where company_id = $1 and user_id = $2', [
    on.companyId,
    on.carla.id,
  ])
  assert.equal(await count(), 1, 'the person leaves with their grants')
  await on.hub.test.asOwner('delete from connectors.connection where id = $1', [filial])
  assert.equal(await count(), 0, 'the connection leaves with its grants')
  assert.deepEqual(
    await on.hub.test.asOwner(
      `select count(*)::int as n from audit.admin_entry where kind = 'DATA_GRANT_SET'`,
    ),
    linesBefore,
  )
})

test('os apps de cada recurso: o app publicado lê as ligações do Projeto que declara, também quando quem publicou saiu', async (t) => {
  const on = await answering(t)
  await on.connect('Filial', false)
  async function apps() {
    const listed = await grantsOf(on.hub, on.companyId).list(on.ana)
    assert.equal(listed.statusCode, 200, listed.body)
    return Object(listed.json()).apps
  }
  assert.deepEqual(await apps(), [
    { projectId: on.projectId, name: 'Pedidos', connectionIds: [on.connectionId], tableIds: [] },
  ])
  await on.hub.test.asOwner('update apps.app set published_by = $1', [on.dora.id])
  const removed = await removeMemberOf(on.hub, on.ana, on.companyId, on.dora.id)
  assert.equal(removed.statusCode, 200, removed.body)
  assert.deepEqual(await apps(), [
    { projectId: on.projectId, name: 'Pedidos', connectionIds: [on.connectionId], tableIds: [] },
  ])
  await on.hub.test.asOwner(
    `update apps.app_version set manifest = jsonb_set(manifest, '{connectors}', '[]')`,
  )
  assert.deepEqual(
    await apps(),
    [],
    'the Projeto holds the Matriz, the version declares no Sankhya',
  )
})

test('a pasta: um ou dois níveis entram e voltam na lista; `__` na ponta, `___` ou um terceiro nível são recusados', async (t) => {
  const on = await companyOn(t)
  const carla = { kind: 'PERSON', personId: on.carla.id }
  function lake(folders: readonly string[]) {
    return {
      ...NO_LAKE,
      silver: { kind: 'FOLDERS', folders, tables: [] },
      gold: { kind: 'FOLDERS', folders, models: [] },
    }
  }
  for (const folder of ['vendas__', '__vendas', 'vendas___norte', 'vendas__norte__sul', 'Vendas']) {
    const refused = await on.grants.lake(on.ana, carla, lake([folder]))
    assert.deepEqual([refused.statusCode, codeOf(refused)], [400, 'REQUEST_MALFORMED'], folder)
  }
  for (const layer of ['silver', 'gold'])
    for (const path of ['vendas__norte', 'rh'])
      await on.hub.test.asOwner(
        'insert into copies.lake_folder (company_id, layer, path) values ($1, $2, $3)',
        [on.companyId, layer, path],
      )
  const set = await on.grants.lake(on.ana, carla, lake(['vendas__norte', 'rh']))
  assert.equal(set.statusCode, 204, set.body)
  const listed = await on.grants.list(on.ana)
  assert.equal(listed.statusCode, 200, listed.body)
  assert.deepEqual(Object(listed.json()).targets, [
    { to: carla, connections: [], lake: lake(['rh', 'vendas__norte']) },
  ])
})
