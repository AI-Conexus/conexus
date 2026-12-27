import assert from 'node:assert/strict'
import type { Hub, Person } from '../../testing/test-hub.ts'
import { call } from '../../testing/test-hub.ts'

export function entriesAt(companyId: string, page?: string): string {
  const at = `/api/companies/${companyId}/admin-entries`
  return page === undefined ? at : `${at}?page=${page}`
}

/** The company's record as its owner reads it, oldest first, without the ids and hours. */
export async function recorded(hub: Hub, owner: Person, companyId: string) {
  const answer = await call(hub, owner, 'GET', entriesAt(companyId))
  assert.equal(answer.statusCode, 200, answer.body)
  const entries: Record<string, unknown>[] = Object(answer.json()).entries
  return entries.reverse().map(({ id: _id, at: _at, ...rest }) => rest)
}

/** The acts recorded after the first `seen`, sorted by kind: two lines of one act share its hour. */
export async function newSince(hub: Hub, owner: Person, companyId: string, seen: number) {
  const entries = await recorded(hub, owner, companyId)
  return entries
    .slice(seen)
    .map((one) => ({ actor: Object(one.actor), entry: Object(one.entry) }))
    .sort((a, b) => String(a.entry.kind).localeCompare(String(b.entry.kind)))
}
