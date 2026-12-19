import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { publish } from '../scripts/factory/compose.ts'
import { makePlan } from '../scripts/factory/plan.ts'
import { snapshot } from '../scripts/factory/source.ts'
import type { Lab } from './factory-fixture.ts'
import { CHANGED, composeIn, HEAD, lab, pinsOf, stagingOf } from './factory-fixture.ts'

function read(...parts: string[]) {
  return readFileSync(join(...parts), 'utf8')
}

function append(file: string, text: string) {
  writeFileSync(file, read(file) + text)
}

test('U3: a new connector is scaffolded, composed again with no diff, and drift is refused', (t) => {
  const here = lab(t)
  const done = composeIn(here, 'first')
  const first = stagingOf(here, 'first')
  assert.deepEqual(done.written, ['operations/pastas.ts', 'operations/eventos.ts'])
  assert.equal(existsSync(join(done.folder, 'operations/horarios.ts')), false)
  const manifest = JSON.parse(read(done.folder, 'factory.manifest.json'))
  assert.deepEqual(
    manifest.operations.map((operation: { id: string }) => operation.id),
    ['pastas', 'eventos'],
  )
  assert.deepEqual(
    manifest.operations[0].files.map((file: { owner: string }) => file.owner),
    ['generated', 'manual', 'manual', 'manual'],
  )

  publish({ staging: first, connectorsDir: here.src, head: HEAD })
  assert.throws(
    () => publish({ staging: first, connectorsDir: here.src, head: HEAD }),
    /appeared since compose/,
  )
  const live = join(here.src, 'museu')
  assert.equal(read(live, 'operations/pastas.ts'), read(done.folder, 'operations/pastas.ts'))

  const again = composeIn(here, 'again')
  assert.equal(again.diff, '')
  assert.equal(
    read(again.folder, 'factory.manifest.json'),
    read(done.folder, 'factory.manifest.json'),
  )

  append(join(live, 'fake.ts'), '// by hand\n')
  assert.equal(composeIn(here, 'manual').diff, '', 'a manual file is kept and shows no diff')
  append(join(live, 'operations/pastas.ts'), '// by hand\n')
  assert.throws(() => composeIn(here, 'edited'), /operations\/pastas.ts was edited by hand/)
  rmSync(join(live, 'operations/pastas.ts'))
  assert.throws(() => composeIn(here, 'removed'), /was removed by hand/)
})

test('U3: the base, the head and a file written by someone else stop a compose or a publish', (t) => {
  const here = lab(t)
  const other = 'c'.repeat(40)
  assert.throws(
    () => composeIn(here, 'base', { head: other, base: HEAD }),
    /base moved: approved a+, HEAD c+/,
  )
  composeIn(here, 'staged')
  const staging = stagingOf(here, 'staged')
  assert.throws(() => publish({ staging, connectorsDir: here.src, head: other }), /head moved/)
  assert.equal(existsSync(join(here.src, 'museu')), false)

  const taken = lab(t)
  mkdirSync(join(taken.src, 'museu/operations'), { recursive: true })
  writeFileSync(join(taken.src, 'museu/operations/pastas.ts'), 'export {}\n')
  writeFileSync(join(taken.src, 'museu/definition.ts'), 'export {}\n')
  assert.throws(
    () => composeIn(taken, 'collision'),
    /collision: museu\/operations\/pastas.ts is not the factory's/,
  )
})

/** A lab whose connector is published once, and a plan of it that rewrites one generated file. */
function published(t: Parameters<typeof lab>[0]) {
  const here = lab(t)
  composeIn(here, 'first')
  publish({ staging: stagingOf(here, 'first'), connectorsDir: here.src, head: HEAD })
  const pins = pinsOf(here)
  return { here, moved: here, pins, plan: makePlan(CHANGED, pins, snapshot(pins, here.sources)) }
}

function crashAt(here: Lab, name: string, step: number) {
  const staging = stagingOf(here, name)
  const stop = new Error('crash')
  assert.throws(
    () =>
      publish({
        staging,
        connectorsDir: here.src,
        head: HEAD,
        after: (done) => {
          if (done === step) throw stop
        },
      }),
    /crash/,
  )
}

test('U3: a publish interrupted at any step resumes', (t) => {
  const { here, moved, pins, plan } = published(t)
  const live = join(here.src, 'museu')
  const before = read(live, 'factory.manifest.json')
  const eventos = read(live, 'operations/eventos.ts')
  for (const step of [1, 2, 3]) {
    const name = `crash-${step}`
    composeIn(here, name, { plan, pins, sources: moved })
    crashAt(here, name, step)
    assert.equal(existsSync(join(live, 'operations/pastas.ts')), true)
    publish({ staging: stagingOf(here, name), connectorsDir: here.src, head: HEAD })
    assert.notEqual(read(live, 'operations/eventos.ts'), eventos)
    const done = read(live, 'factory.manifest.json')
    assert.equal(JSON.parse(done).plan, plan.digest)
    assert.doesNotMatch(done, /previousSha256|pending/)
    writeFileSync(join(live, 'factory.manifest.json'), before)
    writeFileSync(join(live, 'operations/eventos.ts'), eventos)
  }
})

test('U3: a file changed by someone else after compose stops the publish, and two publishes cannot run together', (t) => {
  const { here, moved, pins, plan } = published(t)
  composeIn(here, 'second', { plan, pins, sources: moved })
  const staging = stagingOf(here, 'second')
  const eventos = join(here.src, 'museu/operations/eventos.ts')
  const original = read(eventos)
  append(eventos, '// someone else\n')
  assert.throws(
    () => publish({ staging, connectorsDir: here.src, head: HEAD }),
    /conflict: museu\/operations\/eventos.ts changed since compose/,
  )
  writeFileSync(eventos, original)

  let inner = ''
  publish({
    staging,
    connectorsDir: here.src,
    head: HEAD,
    after: (step) => {
      if (step !== 1) return
      try {
        publish({ staging, connectorsDir: here.src, head: HEAD })
      } catch (error) {
        inner = String(error)
      }
    },
  })
  assert.match(inner, /another publish is running/)
})
