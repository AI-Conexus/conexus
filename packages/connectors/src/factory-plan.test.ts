import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { Brief, makePlan, Plan } from '../scripts/factory/plan.ts'
import { snapshot } from '../scripts/factory/source.ts'
import { BRIEF, lab, openapi, pinsOf, planOf } from './factory-fixture.ts'

test('U2: a plan against the one before lists what was added and what was removed, and never crashes', (t) => {
  const here = lab(t)
  const { plan: before, pins } = planOf(here)
  const inventory = snapshot(pins, here.sources)

  const grown = Brief.parse({
    ...BRIEF,
    operations: [...BRIEF.operations, { ...BRIEF.operations[0], id: 'novas', route: '/new' }],
  })
  const added = makePlan(grown, pins, inventory, before).changes
  assert.deepEqual(added?.added, ['novas'])
  assert.deepEqual(added?.removed, [])
  assert.deepEqual(added?.unchanged, ['pastas', 'eventos', 'horarios'])

  const shrunk = Brief.parse({
    ...BRIEF,
    operations: BRIEF.operations.filter(({ id }) => id !== 'eventos'),
  })
  const removed = makePlan(shrunk, pins, inventory, before).changes
  assert.deepEqual(removed?.removed, ['eventos'])
  assert.deepEqual(removed?.added, [])
  assert.deepEqual(removed?.affected, [])
})

test('U2: an operation with no evidence carries none, and the plan still parses', (t) => {
  const here = lab(t)
  const pins = pinsOf(here)
  pins.operations = pins.operations.filter(({ id }) => id !== 'eventos')
  const plan = makePlan(BRIEF, pins, snapshot(pins, here.sources))
  const bare = plan.operations.find(({ id }) => id === 'eventos')
  assert.deepEqual(
    [
      bare?.state,
      'source' in (bare ?? {}),
      'evidence' in (bare ?? {}),
      'evidenceDigest' in (bare ?? {}),
    ],
    ['review', false, false, false],
  )
  assert.deepEqual(Plan.parse(JSON.parse(JSON.stringify(plan))), plan)
})

test('U1: moving the same lines of a narrative page changes the evidence, and so does a path-level parameter', (t) => {
  const here = lab(t)
  writeFileSync(join(here.sources, 'folders.md'), 'a\nb\na\nb\n')
  const pins = pinsOf(here)
  function digestAt(lines: [number, number]) {
    const moved = structuredClone(pins)
    moved.operations[0] = {
      id: 'pastas',
      source: 'folders',
      evidence: { lines: [lines] },
      status: 'ready',
    }
    return snapshot(moved, here.sources).operations[0]?.digest
  }
  assert.notEqual(digestAt([1, 2]), digestAt([3, 4]))

  function shared(name: string) {
    return openapi().replace(
      '  /events:\n',
      `  /events:\n    parameters:\n      - name: ${name}\n        in: query\n`,
    )
  }
  function digestOfShared(name: string) {
    writeFileSync(join(here.sources, 'museum.yaml'), shared(name))
    const fresh = pinsOf(here)
    return snapshot(fresh, here.sources).operations.find(({ id }) => id === 'eventos')?.digest
  }
  assert.notEqual(digestOfShared('one'), digestOfShared('two'))
})
