import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { ConnectorId } from '@conexus/connector-sdk'
import { sha256 } from '../scripts/factory/canonical.ts'
import type { Composed } from '../scripts/factory/compose.ts'
import { compose } from '../scripts/factory/compose.ts'
import type { Approval, Plan } from '../scripts/factory/plan.ts'
import { Brief, makePlan } from '../scripts/factory/plan.ts'
import type { Pins } from '../scripts/factory/source.ts'
import { snapshot } from '../scripts/factory/source.ts'

// Synthetic fixtures for the Factory's tests: a narrative page and a small single-file OpenAPI.
export const ROOT = join(import.meta.dirname, '../../..')
export const HEAD = 'a'.repeat(40)
const COMMIT = 'b'.repeat(40)
const CARD = 'https://github.com/AI-Conexus/conexus/issues/2298#issuecomment-1'

export const NARRATIVE = `# List folders
Intro
GET /me/mailFolders
Returns the folders directly under the root.
`

export function openapi(description = 'A show.') {
  return `openapi: 3.0.0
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
}

export type Lab = { dir: string; sources: string; src: string }

export function lab(t: TestContext, description?: string): Lab {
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

export function pinsOf(here: Lab): Pins {
  function pin(file: string) {
    return sha256(readFileSync(join(here.sources, file)))
  }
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

const TEXT = { 'pt-BR': 'Lê isto, "com aspas" e o\'apóstrofo.', en: 'Reads this.' }
const FIELDS = { label: TEXT, summary: TEXT }
export const BRIEF = Brief.parse({
  connector: { id: 'museu', name: 'Museu' },
  intent: 'LIVE',
  authorization: 'offline only',
  operations: [
    {
      id: 'pastas',
      subject: 'pastas',
      route: '/me/mailFolders',
      ...FIELDS,
      rows: 'value',
      paging: { kind: 'LINK', limitParam: '$top', next: '@odata.nextLink', max: 100 },
    },
    {
      id: 'eventos',
      subject: 'eventos',
      route: '/events',
      ...FIELDS,
      rows: 'data',
      paging: {
        kind: 'CURSOR',
        cursorParam: '$skiptoken',
        limitParam: '$top',
        next: 'next',
        max: 50,
      },
    },
    {
      id: 'horarios',
      subject: 'horarios',
      route: '/hours',
      ...FIELDS,
      rows: 'value',
      paging: { kind: 'LINK', limitParam: 'per_page', max: 100, base: '/' },
    },
  ],
})

/** The brief with one operation's English summary rewritten: the generated file of `eventos` changes. */
export const CHANGED = Brief.parse({
  ...BRIEF,
  operations: BRIEF.operations.map((operation) =>
    operation.id === 'eventos'
      ? { ...operation, summary: { ...operation.summary, en: 'Reads another thing.' } }
      : operation,
  ),
})

export function planOf(here: Lab, previous?: Plan): { plan: Plan; pins: Pins } {
  const pins = pinsOf(here)
  return { plan: makePlan(BRIEF, pins, snapshot(pins, here.sources), previous), pins }
}

export function approve(plan: Plan, base = HEAD): Approval {
  return { plan: plan.digest, base, approver: 'founder', card: CARD }
}

/** Composes the plan of `here` (or the one given) into `<lab>/<name>`, as the command does. */
export function composeIn(
  here: Lab,
  name: string,
  use: { plan?: Plan; pins?: Pins; sources?: Lab; head?: string; base?: string } = {},
): Composed {
  const made = planOf(here)
  const plan = use.plan ?? made.plan
  const head = use.head ?? HEAD
  return compose({
    plan,
    approval: approve(plan, use.base ?? head),
    pins: use.pins ?? made.pins,
    sourcesDir: (use.sources ?? here).sources,
    connectorsDir: here.src,
    staging: stagingOf(here, name),
    head,
  })
}

export function stagingOf(here: Lab, name: string): string {
  return join(here.dir, name)
}
