import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import type { ConnectionAccess, DataGrantTarget, LakeAccess } from '@conexus/hub-api'
import { queued, withOwnerLock } from '../../platform/test-database.ts'
import { appCalls } from '../connectors/test-app-calls.ts'
import type { Person } from '../identity/test-hub.ts'
import { grantsOf, NO_LAKE, OTHER_READ, READ, usesOn, WRITE } from './test-grants.ts'

const NONE = { kind: 'NONE' } as const
const LAYER = { kind: 'LAYER' } as const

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

  /** The screen one administrator opened: what it showed then, and what saving from it sends. */
  async function screen(person: Person) {
    await standing()
    return {
      saveConnection: (access: ConnectionAccess) =>
        grants.connection(person, grantee, connectionId, access),
      saveLake: (lake: LakeAccess) => grants.lake(person, grantee, lake),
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
  await on.grants.set(on.ana, on.grantee, on.connectionId, {
    kind: 'TOOLS',
    operations: [READ, OTHER_READ],
  })
  const ofAna = await on.screen(on.ana)
  const ofBruno = await on.screen(on.bruno)

  const removed = await ofAna.saveConnection({ kind: 'TOOLS', operations: [READ] })
  assert.equal(removed.statusCode, 204, removed.body)
  await ofBruno.saveConnection({ kind: 'TOOLS', operations: [OTHER_READ, READ, WRITE] })

  assert.equal((await on.carlaUses())[OTHER_READ], false, 'the removed tool came back')
})

test('a camada que um administrador tirou não volta quando o outro salva outra camada', async (t) => {
  const on = await twoAdministrators(t)
  const before = { bronze: LAYER, silver: NONE, gold: NONE }
  assert.equal((await on.grants.lake(on.ana, on.grantee, before)).statusCode, 204)
  const ofAna = await on.screen(on.ana)
  const ofBruno = await on.screen(on.bruno)

  const removed = await ofAna.saveLake({ ...before, bronze: NONE })
  assert.equal(removed.statusCode, 204, removed.body)
  await ofBruno.saveLake({ ...before, silver: LAYER })

  assert.deepEqual((await on.standing()).lake.bronze, NONE, 'the removed layer came back')
})

test('duas gravações ao mesmo tempo: nenhuma que respondeu 204 some', async (t) => {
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
        ofAna.saveLake({ ...before, bronze: NONE }),
        ofBruno.saveLake({ ...before, silver: LAYER }),
      ])
      // Both transactions are open and waiting before either writes.
      await queued(on.hub.test, 2)
      await release()
      return both
    },
  )

  const { lake } = await on.standing()
  if (removed.statusCode === 204) assert.deepEqual(lake.bronze, NONE, "Ana's removal was lost")
  if (added.statusCode === 204) assert.deepEqual(lake.silver, LAYER, "Bruno's grant was lost")
})
