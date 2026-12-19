import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { sha256 } from '../scripts/factory/canonical.ts'
import { checkApproval } from '../scripts/factory/plan.ts'
import type { Pins } from '../scripts/factory/source.ts'
import { snapshot } from '../scripts/factory/source.ts'
import {
  approve,
  composeIn,
  HEAD,
  lab,
  NARRATIVE,
  openapi,
  pinsOf,
  planOf,
  stagingOf,
} from './factory-fixture.ts'

function digestOf(inventory: ReturnType<typeof snapshot>, id: string) {
  return inventory.operations.find((operation) => operation.id === id)?.digest
}

test('U1: a pinned source is checked, and an operation is digested by its own evidence only', (t) => {
  const a = lab(t)
  const b = lab(t, 'Another description.')
  const first = snapshot(pinsOf(a), a.sources)
  assert.deepEqual(first, snapshot(pinsOf(a), a.sources))
  assert.equal(first.operations.find(({ id }) => id === 'pastas')?.ref, 'L3-L4')
  const second = snapshot(pinsOf(b), b.sources)
  assert.notEqual(digestOf(first, 'eventos'), digestOf(second, 'eventos'))
  assert.equal(digestOf(first, 'horarios'), digestOf(second, 'horarios'))
  assert.equal(digestOf(first, 'pastas'), digestOf(second, 'pastas'))

  const pinned = pinsOf(a)
  writeFileSync(join(a.sources, 'folders.md'), `${NARRATIVE}changed\n`)
  assert.throws(() => snapshot(pinned, a.sources), /source pin changed: folders/)
})

test('U1: a range outside the page, a missing operation and a reference out of the file are refused', (t) => {
  const here = lab(t)
  const lines = pinsOf(here)
  lines.operations[0] = {
    id: 'pastas',
    source: 'folders',
    evidence: { lines: [[3, 99]] },
    status: 'ready',
  }
  assert.throws(() => snapshot(lines, here.sources), /lines 3-99 are not in the source/)
  const missing = pinsOf(here)
  missing.operations[1] = {
    id: 'eventos',
    source: 'museum',
    evidence: { method: 'get', path: '/nope' },
    status: 'ready',
  }
  assert.throws(() => snapshot(missing, here.sources), /points at nothing/)
  const outside = lab(t)
  const text = openapi().replace('#/components/schemas/Hours', 'other.yaml#/Hours')
  writeFileSync(join(outside.sources, 'museum.yaml'), text)
  assert.throws(() => snapshot(pinsOf(outside), outside.sources), /leaves the file/)
})

test('U2: a plan is digested by its content, and an approval names it, its base and its evidence', (t) => {
  const here = lab(t)
  const { plan } = planOf(here)
  assert.equal(plan.digest, planOf(here).plan.digest)
  assert.deepEqual(
    plan.operations.map(({ id, state }) => [id, state]),
    [
      ['pastas', 'ready'],
      ['eventos', 'ready'],
      ['horarios', 'review'],
    ],
  )
  assert.match(JSON.stringify(plan.operations[2]), /"reason":"LINK paging waits for card #1671 U4"/)
  checkApproval(plan, approve(plan), HEAD)
  assert.throws(() => checkApproval(plan, approve(plan, 'c'.repeat(40)), HEAD), /base moved/)
  assert.throws(() => checkApproval({ ...plan, intent: 'LAKE' }, approve(plan), HEAD), /edited/)
  const other = { ...approve(plan), plan: 'd'.repeat(64) }
  assert.throws(() => checkApproval(plan, other, HEAD), /approval is for plan/)

  const moved = lab(t, 'Another description.')
  const next = planOf(moved, plan).plan
  assert.notEqual(next.digest, plan.digest)
  assert.deepEqual(next.changes?.affected, ['eventos'])
  assert.deepEqual(next.changes?.unchanged, ['pastas', 'horarios'])
  assert.deepEqual([next.changes?.added, next.changes?.removed], [[], []])
  assert.throws(() => checkApproval(next, approve(plan), HEAD), /approval is for plan/)
})

test('U2: compose refuses a plan whose sources or evidence moved', (t) => {
  const here = lab(t)
  const { plan, pins } = planOf(here)
  writeFileSync(join(here.sources, 'museum.yaml'), openapi('Another description.'))
  assert.throws(() => composeIn(here, 'one', { plan, pins }), /source pin changed: museum/)

  const repinned: Pins = structuredClone(pins)
  repinned.sources = pins.sources.map((source) =>
    source.id === 'museum'
      ? { ...source, sha256: sha256(readFileSync(join(here.sources, 'museum.yaml'))) }
      : source,
  )
  assert.throws(
    () => composeIn(here, 'two', { plan, pins: repinned }),
    /source pin changed: museum/,
  )

  const other = lab(t)
  const planned = planOf(other)
  planned.pins.operations[0] = {
    id: 'pastas',
    source: 'folders',
    evidence: { lines: [[4, 4]] },
    status: 'ready',
  }
  assert.throws(() => composeIn(other, 'three', planned), /evidence of pastas changed/)
  assert.equal(existsSync(stagingOf(here, 'one')), false)
})
