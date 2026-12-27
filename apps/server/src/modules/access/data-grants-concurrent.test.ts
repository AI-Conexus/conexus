import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import type { DataGrantTarget } from '@conexus/contracts'
import { ConnectionAccess, LAKE_LAYERS, LakeAccess } from '@conexus/contracts'
import { appCalls } from '../../hub/connectors/test-app-calls.ts'
import { queued, withOwnerLock } from '../../testing/test-database.ts'
import type { Person } from '../../testing/test-hub.ts'
import { call } from '../../testing/test-hub.ts'
import { grantsOf, NO_LAKE, OTHER_READ, READ, usesOn, WRITE } from './test-grants.ts'

const NONE = { kind: 'NONE' } as const
const LAYER = { kind: 'LAYER' } as const
const WHOLE = { kind: 'LAKE' } as const

function tools(...operations: string[]): ConnectionAccess {
  return ConnectionAccess.parse({ kind: 'TOOLS', operations })
}

/** Two administrators on the access screens, both working on what Carla may use. */
async function twoAdministrators(t: TestContext) {
  const on = await appCalls(t)
  const connectionId = await on.connect('Matriz')
  const grants = grantsOf(on.hub, on.companyId)
  const grantee = { kind: 'PERSON', personId: on.carla.id }
  // A save adds a folder only while the lake lists it.
  await on.hub.test.asOwner(
    `insert into copies.lake_folder (company_id, layer, path)
     values ($1, 'bronze', 'vendas'), ($1, 'bronze', 'compras')`,
    [on.companyId],
  )

  async function standing(): Promise<{ connection: ConnectionAccess; lake: LakeAccess }> {
    const answered = await grants.list(on.ana)
    const targets: DataGrantTarget[] = Object(answered.json()).targets
    const found = targets.find((each) => each.to.kind === 'PERSON')
    return {
      connection: found?.connections[0]?.access ?? NONE,
      lake: found?.lake ?? NO_LAKE,
    }
  }

  /** The screen one administrator opened: every save from it sends what it showed then. */
  async function screen(person: Person) {
    const seen = await standing()
    const base = `/api/companies/${on.companyId}/data-grants`
    return {
      saveConnection: (access: ConnectionAccess) =>
        call(on.hub, person, 'PUT', `${base}/connection`, {
          to: grantee,
          connectionId,
          from: { access: seen.connection },
          set: { access },
        }),
      saveLake: (chosen: Partial<LakeAccess>) =>
        call(on.hub, person, 'PATCH', `${base}/lake`, {
          to: grantee,
          place: WHOLE,
          from: Object.fromEntries(
            LAKE_LAYERS.flatMap((layer) =>
              chosen[layer] === undefined ? [] : [[layer, seen.lake[layer]]],
            ),
          ),
          set: chosen,
        }),
    }
  }

  function carlaUses() {
    return usesOn(on.hub, {
      companyId: on.companyId,
      connectionId,
      person: on.carla,
      role: 'member',
    })
  }

  /** Two writes, both open and waiting before either writes. */
  function released<Answers>(writes: () => Promise<Answers>): Promise<Answers> {
    return withOwnerLock(
      on.hub.test,
      'lock table access.data_grant in access exclusive mode',
      [],
      async (release) => {
        const both = writes()
        await queued(on.hub.test, 2)
        await release()
        return both
      },
    )
  }

  return { ...on, connectionId, grants, grantee, standing, screen, carlaUses, released }
}

function folders(path: string): LakeAccess['bronze'] {
  return LakeAccess.shape.bronze.parse({ kind: 'FOLDERS', folders: [path], tables: [] })
}

test('o acesso à ligação que um administrador tirou não volta quando o outro salva', async (t) => {
  const on = await twoAdministrators(t)
  await on.grants.set(on.ana, on.grantee, on.connectionId, tools(READ, OTHER_READ))
  const ofAna = await on.screen(on.ana)
  const ofBruno = await on.screen(on.bruno)

  const removed = await ofAna.saveConnection(tools(READ))
  assert.equal(removed.statusCode, 204, removed.body)
  const stale = await ofBruno.saveConnection(tools(OTHER_READ, READ, WRITE))
  assert.equal(stale.statusCode, 412, stale.body)
  assert.equal(Object(stale.json()).code, 'WRITE_STALE')

  assert.equal((await on.carlaUses())[OTHER_READ], false, 'the removed tool came back')
})

test('a camada que um administrador tirou não volta quando o outro salva outra camada', async (t) => {
  const on = await twoAdministrators(t)
  const before = { bronze: LAYER, silver: NONE, gold: NONE }
  assert.equal((await on.grants.lake(on.ana, on.grantee, before)).statusCode, 204)
  const ofAna = await on.screen(on.ana)
  const ofBruno = await on.screen(on.bruno)

  const removed = await ofAna.saveLake({ bronze: NONE })
  assert.equal(removed.statusCode, 204, removed.body)
  await ofBruno.saveLake({ silver: LAYER })

  assert.deepEqual((await on.standing()).lake.bronze, NONE, 'the removed layer came back')
})

test('duas gravações ao mesmo tempo em camadas diferentes: as duas valem', async (t) => {
  const on = await twoAdministrators(t)
  const before = { bronze: LAYER, silver: NONE, gold: NONE }
  assert.equal((await on.grants.lake(on.ana, on.grantee, before)).statusCode, 204)
  const ofAna = await on.screen(on.ana)
  const ofBruno = await on.screen(on.bruno)

  const [removed, added] = await on.released(() =>
    Promise.all([ofAna.saveLake({ bronze: NONE }), ofBruno.saveLake({ silver: LAYER })]),
  )

  assert.equal(removed.statusCode, 204, removed.body)
  assert.equal(added.statusCode, 204, added.body)
  assert.deepEqual((await on.standing()).lake, { bronze: NONE, silver: LAYER, gold: NONE })
})

test('duas gravações soltas juntas na mesma camada: uma vale, a outra recebe 412', async (t) => {
  const on = await twoAdministrators(t)
  const ofAna = await on.screen(on.ana)
  const ofBruno = await on.screen(on.bruno)
  const chosen = [folders('vendas'), folders('compras')] as const

  const answered = await on.released(() =>
    Promise.all([ofAna.saveLake({ bronze: chosen[0] }), ofBruno.saveLake({ bronze: chosen[1] })]),
  )

  assert.deepEqual(answered.map((each) => each.statusCode).toSorted(), [204, 412])
  const winner = chosen[answered[0].statusCode === 204 ? 0 : 1]
  assert.deepEqual((await on.standing()).lake.bronze, winner, 'the two lists were added up')
})

test('duas gravações soltas juntas na mesma ligação: uma vale, a outra recebe 412', async (t) => {
  const on = await twoAdministrators(t)
  const ofAna = await on.screen(on.ana)
  const ofBruno = await on.screen(on.bruno)
  const chosen = [tools(READ), tools(WRITE)] as const

  const answered = await on.released(() =>
    Promise.all([ofAna.saveConnection(chosen[0]), ofBruno.saveConnection(chosen[1])]),
  )

  assert.deepEqual(answered.map((each) => each.statusCode).toSorted(), [204, 412])
  const winner = chosen[answered[0].statusCode === 204 ? 0 : 1]
  assert.deepEqual((await on.standing()).connection, winner, 'the two lists were added up')
})

test('a mesma camada mudada por outro: 412, nada é gravado, nem as outras camadas da chamada', async (t) => {
  const on = await twoAdministrators(t)
  const before = { bronze: LAYER, silver: NONE, gold: NONE }
  assert.equal((await on.grants.lake(on.ana, on.grantee, before)).statusCode, 204)
  const ofAna = await on.screen(on.ana)
  const ofBruno = await on.screen(on.bruno)
  assert.equal((await ofAna.saveLake({ bronze: NONE })).statusCode, 204)

  const stale = await ofBruno.saveLake({
    bronze: LakeAccess.shape.bronze.parse({ kind: 'TABLES', tables: [randomUUID()] }),
    gold: LAYER,
  })

  assert.equal(stale.statusCode, 412, stale.body)
  assert.equal(Object(stale.json()).code, 'WRITE_STALE')
  assert.deepEqual((await on.standing()).lake, { bronze: NONE, silver: NONE, gold: NONE })
  const lines = await on.hub.test.asOwner(
    `select 1 from audit.admin_entry where kind = 'DATA_GRANT_SET'`,
  )
  assert.equal(lines.length, 2, 'the refused write leaves no line')
})

test('repetir o que já vale responde 204 sem segunda linha, mesmo de uma tela antiga', async (t) => {
  const on = await twoAdministrators(t)
  const ofAna = await on.screen(on.ana)
  const ofBruno = await on.screen(on.bruno)
  for (const save of [ofAna.saveLake, ofBruno.saveLake, ofAna.saveLake])
    assert.equal((await save({ silver: LAYER })).statusCode, 204)
  const lines = await on.hub.test.asOwner(
    `select 1 from audit.admin_entry where kind = 'DATA_GRANT_SET'`,
  )
  assert.equal(lines.length, 1)
})

test('a ordem em que a tela marcou não conta: nem para repetir, nem no que ela viu', async (t) => {
  const on = await twoAdministrators(t)
  const both = LakeAccess.shape.bronze.parse({
    kind: 'FOLDERS',
    folders: ['vendas', 'compras'],
    tables: [],
  })
  const ofAna = await on.screen(on.ana)
  const ofBruno = await on.screen(on.bruno)
  assert.equal((await ofAna.saveLake({ bronze: both })).statusCode, 204)
  const repeated = await ofBruno.saveLake({ bronze: both })
  assert.equal(repeated.statusCode, 204, repeated.body)

  const base = `/api/companies/${on.companyId}/data-grants`
  const cleared = await call(on.hub, on.ana, 'PATCH', `${base}/lake`, {
    to: on.grantee,
    place: WHOLE,
    from: { bronze: both },
    set: { bronze: NONE },
  })
  assert.equal(cleared.statusCode, 204, cleared.body)
  assert.deepEqual((await on.standing()).lake.bronze, NONE)
})

test('sem dizer o que viu, parte por parte, a gravação é recusada', async (t) => {
  const on = await twoAdministrators(t)
  const base = `/api/companies/${on.companyId}/data-grants`
  const to = on.grantee
  const connection = { to, connectionId: on.connectionId, set: { access: { kind: 'READ' } } }
  const refused = [
    ['PUT', 'connection', connection],
    ['PUT', 'connection', { ...connection, from: {} }],
    ['PUT', 'connection', { ...connection, from: {}, set: {} }],
    ['PATCH', 'lake', { to, place: WHOLE, set: NO_LAKE }],
    ['PATCH', 'lake', { to, place: WHOLE, from: {}, set: {} }],
    ['PATCH', 'lake', { to, place: WHOLE, from: { bronze: NONE }, set: { gold: LAYER } }],
    [
      'PATCH',
      'lake',
      { to, place: WHOLE, from: { bronze: NONE }, set: { bronze: LAYER, gold: LAYER } },
    ],
    [
      'PATCH',
      'lake',
      { to, place: WHOLE, from: { bronze: NONE, gold: NONE }, set: { bronze: LAYER } },
    ],
    [
      'PATCH',
      'lake',
      { to, place: WHOLE, from: { bronze: NONE, x: NONE }, set: { bronze: LAYER, x: NONE } },
    ],
  ] as const
  for (const [method, what, body] of refused) {
    const answered = await call(on.hub, on.ana, method, `${base}/${what}`, body)
    assert.equal(Object(answered.json()).code, 'REQUEST_MALFORMED', JSON.stringify(body))
  }
  assert.deepEqual((await on.standing()).lake, NO_LAKE)
})
