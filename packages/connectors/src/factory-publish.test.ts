import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { publish } from '../scripts/factory/compose.ts'
import { Brief, makePlan } from '../scripts/factory/plan.ts'
import { snapshot } from '../scripts/factory/source.ts'
import { BRIEF, composeIn, HEAD, lab, pinsOf, stagingOf } from './factory-fixture.ts'

function read(...parts: string[]) {
  return readFileSync(join(...parts), 'utf8')
}

/** A published connector, and a second plan of the same connector that changes one description. */
function published(t: Parameters<typeof lab>[0]) {
  const here = lab(t)
  composeIn(here, 'first')
  publish({ staging: stagingOf(here, 'first'), connectorsDir: here.src, head: HEAD })
  const moved = lab(t, 'Another description.')
  const pins = pinsOf(moved)
  return { here, moved, pins, plan: makePlan(BRIEF, pins, snapshot(pins, moved.sources)) }
}

test('U3: a staging folder in use is refused, and so is a staged file changed after compose', (t) => {
  const here = lab(t)
  const done = composeIn(here, 'staged')
  assert.throws(() => composeIn(here, 'staged'), /staging .* is not empty/)

  writeFileSync(join(done.folder, 'operations/pastas.ts'), '// changed after compose\n')
  assert.throws(
    () => publish({ staging: stagingOf(here, 'staged'), connectorsDir: here.src, head: HEAD }),
    /staged museu\/operations\/pastas.ts changed after compose/,
  )
  assert.equal(existsSync(join(here.src, 'museu')), false)
})

test('U3: a manifest changed by someone else after compose stops the publish', (t) => {
  const { here, moved, pins, plan } = published(t)
  composeIn(here, 'second', { plan, pins, sources: moved })
  const manifest = join(here.src, 'museu/factory.manifest.json')
  writeFileSync(manifest, `${read(manifest)}\n`)
  assert.throws(
    () => publish({ staging: stagingOf(here, 'second'), connectorsDir: here.src, head: HEAD }),
    /conflict: museu\/factory.manifest.json changed since compose/,
  )
})

test('U3: a compose after a publish that crashed is not refused as an edit by hand', (t) => {
  const { here, moved, pins, plan } = published(t)
  composeIn(here, 'crashed', { plan, pins, sources: moved })
  const stop = new Error('crash')
  assert.throws(
    () =>
      publish({
        staging: stagingOf(here, 'crashed'),
        connectorsDir: here.src,
        head: HEAD,
        after: (step) => {
          if (step === 3) throw stop
        },
      }),
    /crash/,
  )
  assert.doesNotThrow(() => composeIn(here, 'after', { plan, pins, sources: moved }))
})

test('U3: an operation dropped from the plan loses its generated file, and the manifest forgets it', (t) => {
  const { here, moved, pins } = published(t)
  const brief = Brief.parse({
    ...BRIEF,
    operations: BRIEF.operations.filter(({ id }) => id !== 'pastas'),
  })
  const plan = makePlan(brief, pins, snapshot(pins, moved.sources))
  const done = composeIn(here, 'drop', { plan, pins, sources: moved })
  assert.equal(existsSync(join(done.folder, 'operations/pastas.ts')), false)
  assert.doesNotMatch(read(done.folder, 'factory.manifest.json'), /pastas/)
  publish({ staging: stagingOf(here, 'drop'), connectorsDir: here.src, head: HEAD })
  assert.equal(existsSync(join(here.src, 'museu/operations/pastas.ts')), false)
  assert.equal(existsSync(join(here.src, 'museu/operations/eventos.ts')), true)
})
