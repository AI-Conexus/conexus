import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { ConnectorId } from '@conexus/connector-sdk'
import { sha256 } from '../scripts/factory/canonical.ts'
import { compose, publish } from '../scripts/factory/compose.ts'
import {
  type Approval,
  Brief,
  checkApproval,
  makePlan,
  type Plan,
} from '../scripts/factory/plan.ts'
import { formatted } from '../scripts/factory/render.ts'
import { report } from '../scripts/factory/report.ts'
import { type Pins, snapshot } from '../scripts/factory/source.ts'

const ROOT = join(import.meta.dirname, '../../..')
const HEAD = 'a'.repeat(40)
const COMMIT = 'b'.repeat(40)
const CARD = 'https://github.com/AI-Conexus/conexus/issues/2298#issuecomment-1'

const NARRATIVE = `# List folders
Intro
GET /me/mailFolders
Returns the folders directly under the root.
`
const openapi = (description = 'A show.') => `openapi: 3.0.0
paths:
  /events:
    get:
      responses:
        '200':
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Events'
  /hours:
    get:
      responses:
        '200':
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Hours'
components:
  schemas:
    Events:
      type: object
      properties:
        next: { type: string }
        data:
          type: array
          items: { $ref: '#/components/schemas/Event' }
    Event:
      type: object
      properties:
        description: { $ref: '#/components/schemas/EventDescription' }
    EventDescription:
      type: string
      description: ${description}
    Hours:
      type: object
`

type Lab = { dir: string; sources: string; src: string }

function lab(t: { after: (callback: () => void) => void }, description?: string): Lab {
  const dir = mkdtempSync(join(tmpdir(), 'factory-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const sources = join(dir, 'sources')
  const src = join(dir, 'src')
  mkdirSync(sources)
  mkdirSync(src)
  writeFileSync(join(sources, 'folders.md'), NARRATIVE)
  writeFileSync(join(sources, 'museum.yaml'), openapi(description))
  return { dir, sources, src }
}

function pinsOf(here: Lab): Pins {
  const pin = (file: string) => sha256(readFileSync(join(here.sources, file)))
  const common = { repo: 'example/docs', commit: COMMIT }
  return {
    connector: { id: ConnectorId.parse('museu'), name: 'Museu' },
    sources: [
      {
        ...common,
        id: 'folders',
        kind: 'narrative',
        path: 'docs/folders.md',
        sha256: pin('folders.md'),
      },
      {
        ...common,
        id: 'museum',
        kind: 'openapi',
        path: 'openapi.yaml',
        sha256: pin('museum.yaml'),
      },
    ],
    operations: [
      { id: 'pastas', source: 'folders', evidence: { lines: [[3, 4]] }, status: 'ready' },
      {
        id: 'eventos',
        source: 'museum',
        evidence: { method: 'get', path: '/events' },
        status: 'ready',
      },
      {
        id: 'horarios',
        source: 'museum',
        evidence: { method: 'get', path: '/hours' },
        status: 'ready',
      },
    ],
  }
}

const text = { 'pt-BR': 'Lê isto, "com aspas" e o\'apóstrofo.', en: 'Reads this.' }
const BRIEF = Brief.parse({
  connector: { id: 'museu', name: 'Museu' },
  intent: 'LIVE',
  authorization: 'offline only',
  operations: [
    {
      id: 'pastas',
      subject: 'pastas',
      route: '/me/mailFolders',
      label: text,
      summary: text,
      rows: 'value',
      paging: { kind: 'NONE' },
    },
    {
      id: 'eventos',
      subject: 'eventos',
      route: '/events',
      label: text,
      summary: text,
      rows: 'data',
      paging: {
        kind: 'CURSOR',
        cursorParam: '$skiptoken',
        limitParam: '$top',
        next: '@odata.nextLink',
        max: 50,
      },
    },
    {
      id: 'horarios',
      subject: 'horarios',
      route: '/hours',
      label: text,
      summary: text,
      rows: 'value',
      paging: { kind: 'LINK' },
    },
  ],
})

function planOf(here: Lab, previous?: Plan): { plan: Plan; pins: Pins } {
  const pins = pinsOf(here)
  return { plan: makePlan(BRIEF, pins, snapshot(pins, here.sources), previous), pins }
}
const approve = (plan: Plan, base = HEAD): Approval => ({
  plan: plan.digest,
  base,
  approver: 'founder',
  card: CARD,
})

function composeIn(here: Lab, name: string, head = HEAD, change?: (plan: Plan) => Plan) {
  const { plan, pins } = planOf(here)
  const made = change?.(plan) ?? plan
  return {
    staging: join(here.dir, name),
    run: () =>
      compose({
        plan: made,
        approval: approve(made, head),
        pins,
        sourcesDir: here.sources,
        connectorsDir: here.src,
        staging: join(here.dir, name),
        head,
      }),
  }
}

test('U1: a pinned source is checked, and an operation is digested by its own evidence only', (t) => {
  const a = lab(t)
  const b = lab(t, 'Another description.')
  const first = snapshot(pinsOf(a), a.sources)
  assert.deepEqual(first, snapshot(pinsOf(a), a.sources))
  assert.deepEqual(first.operations.find(({ id }) => id === 'pastas')?.ref, 'L3-L4')
  const second = snapshot(pinsOf(b), b.sources)
  const digest = (inventory: typeof first, id: string) =>
    inventory.operations.find((o) => o.id === id)?.digest
  assert.notEqual(digest(first, 'eventos'), digest(second, 'eventos'))
  assert.equal(digest(first, 'horarios'), digest(second, 'horarios'))
  assert.equal(digest(first, 'pastas'), digest(second, 'pastas'))

  const pinned = pinsOf(a)
  writeFileSync(join(a.sources, 'folders.md'), `${NARRATIVE}changed\n`)
  assert.throws(() => snapshot(pinned, a.sources), /source pin changed: folders/)
  const lines = pinsOf(b)
  lines.operations[0] = {
    id: 'pastas',
    source: 'folders',
    evidence: { lines: [[3, 99]] },
    status: 'ready',
  }
  assert.throws(() => snapshot(lines, b.sources), /lines 3-99 are not in the source/)
  const missing = pinsOf(b)
  missing.operations[1] = {
    id: 'eventos',
    source: 'museum',
    evidence: { method: 'get', path: '/nope' },
    status: 'ready',
  }
  assert.throws(() => snapshot(missing, b.sources), /points at nothing/)
  const outside = lab(t)
  writeFileSync(
    join(outside.sources, 'museum.yaml'),
    openapi().replace('#/components/schemas/Hours', 'other.yaml#/Hours'),
  )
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
  assert.match(plan.operations[2]?.reason ?? '', /#1671 U4/)
  checkApproval(plan, approve(plan), HEAD)
  assert.throws(() => checkApproval(plan, approve(plan, 'c'.repeat(40)), HEAD), /base moved/)
  assert.throws(() => checkApproval({ ...plan, intent: 'LAKE' }, approve(plan), HEAD), /edited/)
  assert.throws(
    () => checkApproval(plan, { ...approve(plan), plan: 'd'.repeat(64) }, HEAD),
    /approval is for plan/,
  )

  const moved = lab(t, 'Another description.')
  const next = planOf(moved, plan).plan
  assert.notEqual(next.digest, plan.digest)
  assert.deepEqual(next.changes?.affected, ['eventos'])
  assert.deepEqual(next.changes?.unchanged, ['pastas', 'horarios'])
  assert.throws(() => checkApproval(next, approve(plan), HEAD), /approval is for plan/)
})

test('U2: compose refuses a plan whose sources or evidence moved', (t) => {
  const here = lab(t)
  const { plan, pins } = planOf(here)
  const staging = (name: string) => join(here.dir, name)
  const at = (pinsNow: Pins, name: string) =>
    compose({
      plan,
      approval: approve(plan),
      pins: pinsNow,
      sourcesDir: here.sources,
      connectorsDir: here.src,
      staging: staging(name),
      head: HEAD,
    })
  writeFileSync(join(here.sources, 'museum.yaml'), openapi('Another description.'))
  assert.throws(() => at(pins, 'one'), /source pin changed: museum/)
  const repinned = structuredClone(pins)
  repinned.sources[1] = {
    ...pins.sources[1],
    sha256: sha256(readFileSync(join(here.sources, 'museum.yaml'))),
  } as Pins['sources'][number]
  assert.throws(() => at(repinned, 'two'), /source pin changed: museum/)
  const other = lab(t)
  const { plan: planned, pins: reread } = planOf(other)
  reread.operations[0] = {
    id: 'pastas',
    source: 'folders',
    evidence: { lines: [[4, 4]] },
    status: 'ready',
  }
  assert.throws(
    () =>
      compose({
        plan: planned,
        approval: approve(planned),
        pins: reread,
        sourcesDir: other.sources,
        connectorsDir: other.src,
        staging: staging('three'),
        head: HEAD,
      }),
    /evidence of pastas changed/,
  )
  assert.equal(existsSync(staging('one')), false)
})

test('U3: a new connector is scaffolded, composed again with no diff, and drift is refused', (t) => {
  const here = lab(t)
  const first = composeIn(here, 'first')
  const done = first.run()
  assert.deepEqual(done.written, ['operations/pastas.ts', 'operations/eventos.ts'])
  assert.equal(existsSync(join(first.staging, 'after/museu/operations/horarios.ts')), false)
  const manifest = JSON.parse(readFileSync(join(done.folder, 'factory.manifest.json'), 'utf8'))
  assert.deepEqual(
    manifest.operations.map((o: { id: string }) => o.id),
    ['pastas', 'eventos'],
  )
  assert.deepEqual(
    manifest.operations[0].files.map((f: { owner: string }) => f.owner),
    ['generated', 'manual', 'manual', 'manual'],
  )
  assert.equal(JSON.parse(readFileSync(join(first.staging, 'stage.json'), 'utf8')).existed, false)

  publish({ staging: first.staging, connectorsDir: here.src, head: HEAD })
  assert.throws(
    () => publish({ staging: first.staging, connectorsDir: here.src, head: HEAD }),
    /appeared since compose/,
  )
  const live = join(here.src, 'museu')
  assert.equal(
    readFileSync(join(live, 'operations/pastas.ts'), 'utf8'),
    readFileSync(join(done.folder, 'operations/pastas.ts'), 'utf8'),
  )

  const again = composeIn(here, 'again').run()
  assert.equal(again.diff, '')
  assert.equal(
    readFileSync(join(done.folder, 'factory.manifest.json'), 'utf8'),
    readFileSync(join(again.folder, 'factory.manifest.json'), 'utf8'),
  )

  writeFileSync(join(live, 'fake.ts'), `${readFileSync(join(live, 'fake.ts'), 'utf8')}// by hand\n`)
  assert.equal(composeIn(here, 'manual').run().diff, '', 'a manual file is kept and shows no diff')
  writeFileSync(
    join(live, 'operations/pastas.ts'),
    `${readFileSync(join(live, 'operations/pastas.ts'), 'utf8')}// by hand\n`,
  )
  assert.throws(() => composeIn(here, 'edited').run(), /operations\/pastas.ts was edited by hand/)
  rmSync(join(live, 'operations/pastas.ts'))
  assert.throws(() => composeIn(here, 'removed').run(), /was removed by hand/)
})

test('U3: the base, the head and a file written by someone else stop a compose or a publish', (t) => {
  const here = lab(t)
  const { plan, pins } = planOf(here)
  assert.throws(
    () =>
      compose({
        plan,
        approval: approve(plan),
        pins,
        sourcesDir: here.sources,
        connectorsDir: here.src,
        staging: join(here.dir, 'base'),
        head: 'c'.repeat(40),
      }),
    /base moved: approved a+, HEAD c+/,
  )
  const staged = composeIn(here, 'staged')
  staged.run()
  assert.throws(
    () => publish({ staging: staged.staging, connectorsDir: here.src, head: 'c'.repeat(40) }),
    /head moved/,
  )
  assert.equal(existsSync(join(here.src, 'museu')), false)

  const taken = lab(t)
  mkdirSync(join(taken.src, 'museu/operations'), { recursive: true })
  writeFileSync(join(taken.src, 'museu/operations/pastas.ts'), 'export {}\n')
  writeFileSync(join(taken.src, 'museu/definition.ts'), 'export {}\n')
  assert.throws(
    () => composeIn(taken, 'collision').run(),
    /collision: museu\/operations\/pastas.ts is not the factory's/,
  )
})

test('U3: a publish interrupted at any step resumes, and two publishes cannot run together', (t) => {
  const here = lab(t)
  const first = composeIn(here, 'first')
  first.run()
  publish({ staging: first.staging, connectorsDir: here.src, head: HEAD })
  // A source changes: eventos is regenerated, pastas is not.
  const live = join(here.src, 'museu')
  const moved = lab(t, 'Another description.')
  const pins = pinsOf(moved)
  const before = JSON.parse(readFileSync(join(live, 'factory.manifest.json'), 'utf8'))
  const plan = makePlan(BRIEF, pins, snapshot(pins, moved.sources))
  assert.notEqual(plan.digest, before.plan)
  for (const crash of [1, 2, 3]) {
    const name = `crash-${crash}`
    compose({
      plan,
      approval: approve(plan),
      pins,
      sourcesDir: moved.sources,
      connectorsDir: here.src,
      staging: join(here.dir, name),
      head: HEAD,
    })
    const stop = new Error('crash')
    assert.throws(
      () =>
        publish({
          staging: join(here.dir, name),
          connectorsDir: here.src,
          head: HEAD,
          after: (step) => {
            if (step === crash) throw stop
          },
        }),
      /crash/,
    )
    // The folder is still composable: nothing reads as hand edited.
    assert.equal(existsSync(join(live, 'operations/pastas.ts')), true)
    publish({ staging: join(here.dir, name), connectorsDir: here.src, head: HEAD })
    const done = JSON.parse(readFileSync(join(live, 'factory.manifest.json'), 'utf8'))
    assert.equal(done.plan, plan.digest)
    assert.equal(JSON.stringify(done).includes('previousSha256'), false)
    assert.equal(JSON.stringify(done).includes('pending'), false)
    rmSync(join(live, 'factory.manifest.json'))
    writeFileSync(join(live, 'factory.manifest.json'), JSON.stringify(before))
    writeFileSync(
      join(live, 'operations/eventos.ts'),
      readFileSync(join(first.staging, 'after/museu/operations/eventos.ts'), 'utf8'),
    )
  }

  const second = join(here.dir, 'second')
  compose({
    plan,
    approval: approve(plan),
    pins,
    sourcesDir: moved.sources,
    connectorsDir: here.src,
    staging: second,
    head: HEAD,
  })
  let inner = ''
  publish({
    staging: second,
    connectorsDir: here.src,
    head: HEAD,
    after: (step) => {
      if (step !== 1) return
      try {
        publish({ staging: second, connectorsDir: here.src, head: HEAD })
      } catch (error) {
        inner = (error as Error).message
      }
    },
  })
  assert.match(inner, /another publish is running/)
})

test('U3 and U4: the generated code is formatted, compiles, and the report tells what is left', (t) => {
  const here = lab(t)
  const staged = composeIn(here, 'staged')
  const done = staged.run()
  for (const path of done.written) {
    const file = readFileSync(join(done.folder, path), 'utf8')
    assert.equal(formatted(`packages/connectors/src/museu/${path}`, file), file)
    assert.match(file, /^\/\/ Generated by the Connector Factory/)
    assert.doesNotMatch(file, /\.invalid/)
  }
  writeFileSync(join(staged.staging, 'package.json'), '{"type":"module"}')
  writeFileSync(
    join(staged.staging, 'tsconfig.json'),
    JSON.stringify({ extends: join(ROOT, 'tsconfig.base.json'), include: ['after'] }),
  )
  const tsc = spawnSync(
    join(ROOT, 'node_modules/.bin/tsc'),
    ['-p', join(staged.staging, 'tsconfig.json')],
    { encoding: 'utf8' },
  )
  assert.equal(tsc.status, 0, tsc.stdout)

  const text = report(staged.staging, here.src)
  assert.match(text, /Laboratory report/)
  assert.match(
    text,
    /\| eventos \| ready \| https:\/\/github.com\/example\/docs\/blob\/b+\/openapi.yaml \(#\/paths\/~1events\/get\) \| operations\/eventos.ts, not wired \|/,
  )
  assert.match(text, /\| horarios \| review: LINK paging waits for card #1671 U4 \|/)
  assert.match(text, /does not list museu/)
  assert.match(text, /PASS: 11 passed, 0 failed/)
  assert.match(text, /- definition\.ts:\d+/)
  assert.match(text, /- fake\.ts:|- skill\//)
})

test('the command prints its steps, and refuses with a line and a code', () => {
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [join(ROOT, 'packages/connectors/scripts/factory.ts'), ...args], {
      encoding: 'utf8',
      env: {},
    })
  assert.match(run('--help').stdout, /usage: pnpm run factory/)
  const refused = run('compose')
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /^REFUSED: /)
})
