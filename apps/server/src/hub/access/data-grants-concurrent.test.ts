import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import type { DataGrantTarget } from '@conexus/hub-api'
import { ConnectionAccess, LAKE_LAYERS, LakeAccess } from '@conexus/hub-api'
import { queued, withOwnerLock } from '../../platform/test-database.ts'
import { appCalls } from '../connectors/test-app-calls.ts'
import type { Person } from '../identity/test-hub.ts'
import { call } from '../identity/test-hub.ts'
import { grantsOf, NO_LAKE, OTHER_READ, READ, usesOn, WRITE } from './test-grants.ts'

const NONE = { kind: 'NONE' } as const
const LAYER = { kind: 'LAYER' } as const

function tools(...operations: string[]): ConnectionAccess {
  return ConnectionAccess.parse({ kind: 'TOOLS', operations })
}

/** Two administrators on the access screens, both working on what Carla may use. */
async function twoAdministrators(t: TestContext) {
  const on = await appCalls(t)
  const connectionId = await on.connect('Matriz')
  const grants = grantsOf(on.hub, on.companyId)
  const grantee = { kind: 'PERSON', personId: on.carla.id }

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
          from: seen.connection,
          access,
        }),
      saveLake: (chosen: Partial<LakeAccess>) =>
        call(on.hub, person, 'PATCH', `${base}/lake`, {
          to: grantee,
          lake: Object.fromEntries(
            LAKE_LAYERS.flatMap((layer) =>
              chosen[layer] === undefined
                ? []
                : [[layer, { from: seen.lake[layer], access: chosen[layer] }]],
            ),
          ),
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

  return { ...on, connectionId, grants, grantee, standing, screen, carlaUses }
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

  const [removed, added] = await withOwnerLock(
    on.hub.test,
    'lock table access.data_grant in access exclusive mode',
    [],
    async (release) => {
      const both = Promise.all([
        ofAna.saveLake({ bronze: NONE }),
        ofBruno.saveLake({ silver: LAYER }),
      ])
      // Both transactions are open and waiting before either writes.
      await queued(on.hub.test, 2)
      await release()
      return both
    },
  )

  assert.equal(removed.statusCode, 204, removed.body)
  assert.equal(added.statusCode, 204, added.body)
  assert.deepEqual((await on.standing()).lake, { bronze: NONE, silver: LAYER, gold: NONE })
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

test('sem dizer o que viu, a gravação é recusada', async (t) => {
  const on = await twoAdministrators(t)
  const base = `/api/companies/${on.companyId}/data-grants`
  const connection = await call(on.hub, on.ana, 'PUT', `${base}/connection`, {
    to: on.grantee,
    connectionId: on.connectionId,
    access: { kind: 'READ' },
  })
  const lake = await call(on.hub, on.ana, 'PATCH', `${base}/lake`, {
    to: on.grantee,
    lake: NO_LAKE,
  })
  for (const answered of [connection, lake])
    assert.equal(Object(answered.json()).code, 'REQUEST_MALFORMED', answered.body)
})
