import assert from 'node:assert/strict'
import type { Database } from '../../platform/database.ts'
import { queued, withOwnerLock } from '../../platform/test-database.ts'
import { memberDoors } from './member-doors.ts'
import type { Hub, Person } from './test-hub.ts'
import { changeRoleOf } from './test-library.ts'

type Answer = Awaited<ReturnType<typeof changeRoleOf>>

/** The owner makes an administrator a member, by the route a person uses. */
export function demote(hub: Hub, owner: Person, companyId: string, admin: Person) {
  return changeRoleOf(hub, owner, companyId, admin.id, 'member')
}

/**
 * A request held on the owner's lock while its asker's role is taken (security S8): the taking
 * queues behind the request's admission and answers only after the lock is let go.
 */
export function revokedMidway(
  hub: Hub,
  lock: Readonly<{ text: string; values?: unknown[] }>,
  request: () => Promise<Answer>,
  revoke: () => Promise<Answer>,
) {
  return withOwnerLock(hub.test, lock.text, lock.values ?? [], async (release) => {
    const answered = { request: false, revoke: false }
    const asked = request().finally(() => {
      answered.request = true
    })
    await queued(hub.test, 1, asked)
    assert.equal(answered.request, false, 'the request waits on the lock')
    const revoking = revoke().finally(() => {
      answered.revoke = true
    })
    await queued(hub.test, 2, revoking)
    assert.equal(answered.revoke, false, 'the role is taken only after the request ends')
    await release()
    return Promise.all([asked, revoking])
  })
}

/** The member's doors over another database, for a test that silences the Hub's own; no library command opens. */
export function memberDoorsOver(database: Database) {
  return memberDoors(database, () => Promise.reject(new Error('no library command in this test')))
}
