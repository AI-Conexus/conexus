// The walls around the connector packages: one bad import for each, and the ways in that stay open.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { importing, PUBLIC, plant, ROOT, removePlanted } from './test-rules.ts'

after(removePlanted)

type Violation = { from: string; to: string; rule: { name: string } }

function cruise(dir: string, config: string, links: Record<string, string>): Violation[] {
  cpSync(join(ROOT, 'tsconfig.base.json'), join(dir, 'tsconfig.base.json'))
  mkdirSync(join(dir, 'node_modules/@conexus'), { recursive: true })
  for (const [name, target] of Object.entries(links))
    symlinkSync(target, join(dir, 'node_modules', name))
  const run = spawnSync(
    join(ROOT, 'node_modules/.bin/depcruise'),
    ['.', '--config', join(ROOT, config), '--output-type', 'json'],
    { cwd: dir, encoding: 'utf8', timeout: 120_000 },
  )
  return JSON.parse(run.stdout).summary.violations
}

const CORE = '@conexus/connector-sdk'
const CORE_TESTING = '@conexus/connector-sdk/testing'
const EXECUTOR_ONLY = 'connectors-kit-only-in-the-executor'
const DOUBLES_ONLY = 'sdk-doubles-only-in-tests-and-doubles'
const STANDS_ALONE = 'connector-sdk-stands-alone'

/** [rule, planted file, what it imports] */
const REFUSED: [string, string, string][] = [
  [EXECUTOR_ONLY, 'apps/web/src/hub/a/core.ts', CORE],
  [EXECUTOR_ONLY, 'apps/server/src/hub/copies/core.ts', CORE],
  ['app-reads-only-the-kit-calls', 'packages/app/src/core.ts', CORE],
  ['app-reads-kit-types-only', 'packages/app/src/core.ts', CORE],
  [
    'agents-and-apps-reach-data-only-through-the-contract',
    'apps/server/src/harness/memory/a.ts',
    CORE,
  ],
  ['adapter-reads-only-the-kit-index', 'apps/extraction/tap/src/core.ts', CORE],
  ['adapter-tests-read-the-kit-index-and-testing', 'apps/extraction/tap/src/test-core.ts', CORE],
  [STANDS_ALONE, 'packages/connector-sdk/src/uses-a-connector.ts', '@conexus/connectors'],
  [STANDS_ALONE, 'packages/connector-sdk/src/uses-an-app.ts', '../../../apps/server/src/main.ts'],
  [DOUBLES_ONLY, 'apps/server/src/hub/connectors/uses-double.ts', CORE_TESTING],
  [DOUBLES_ONLY, 'packages/connectors/src/acme/definition.ts', CORE_TESTING],
]

const ACCEPTED: Record<string, string> = {
  'apps/server/src/hub/connectors/executor.ts': CORE,
  'packages/connectors/src/acme/operations.ts': CORE,
  'packages/connectors/src/acme/fake.ts': CORE_TESTING,
  'packages/connectors/src/acme/acme.test.ts': CORE_TESTING,
  'packages/connectors/src/testing.ts': CORE_TESTING,
}

function manifest(name: string, entries: string[]): string {
  const exports = entries.map((entry) => [
    entry === 'index' ? '.' : `./${entry}`,
    `./src/${entry}.ts`,
  ])
  return JSON.stringify({ name, type: 'module', exports: Object.fromEntries(exports) })
}

let violations: Violation[] = []
before(() => {
  const files: Record<string, string> = {
    'packages/connectors/package.json': manifest('@conexus/connectors', ['index']),
    'packages/connectors/src/index.ts': PUBLIC,
    'packages/connector-sdk/package.json': manifest(CORE, ['index', 'testing']),
    'packages/connector-sdk/src/index.ts': PUBLIC,
    'packages/connector-sdk/src/testing.ts': PUBLIC,
    'apps/server/src/main.ts': PUBLIC,
  }
  for (const [, file, target] of REFUSED) files[file] = importing(target)
  for (const [file, target] of Object.entries(ACCEPTED)) files[file] = importing(target)
  const dir = plant(files)
  violations = cruise(dir, '.dependency-cruiser.cjs', {
    '@conexus/connectors': join(dir, 'packages/connectors'),
    '@conexus/connector-sdk': join(dir, 'packages/connector-sdk'),
  })
})

for (const [rule, file, target] of REFUSED) {
  test(`dependency-cruiser recusa ${rule}: ${file} importa ${target}`, () => {
    assert.ok(
      violations.some((violation) => violation.rule.name === rule && violation.from === file),
      `${rule} did not fire on ${file}`,
    )
  })
}

test('dependency-cruiser aceita as portas do núcleo', () => {
  assert.deepEqual(
    violations.filter((violation) => Object.hasOwn(ACCEPTED, violation.from)),
    [],
  )
})

/** A driver that resolves, as in the repository, where the main config drops it from the graph. */
const DRIVERS: [string, string, string][] = [
  [STANDS_ALONE, 'packages/connector-sdk/src/pg.ts', 'pg'],
  [STANDS_ALONE, 'packages/connector-sdk/src/drizzle.ts', 'drizzle-orm'],
  [STANDS_ALONE, 'packages/connector-sdk/src/fastify.ts', 'fastify'],
  ['connectors-kit-stands-alone', 'packages/connectors/src/pg.ts', 'pg'],
]

test('o segundo passe de pnpm run deps recusa um driver que resolve', () => {
  const { scripts } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  assert.match(
    scripts.deps,
    /depcruise packages\/connector-sdk packages\/connectors --config \.dependency-cruiser-drivers\.cjs/,
  )
  const dir = plant(Object.fromEntries(DRIVERS.map(([, file, name]) => [file, importing(name)])))
  const refused = cruise(
    dir,
    '.dependency-cruiser-drivers.cjs',
    Object.fromEntries(
      ['pg', 'drizzle-orm', 'fastify'].map((name) => [name, join(ROOT, 'node_modules', name)]),
    ),
  )
  for (const [rule, file] of DRIVERS)
    assert.ok(
      refused.some((violation) => violation.rule.name === rule && violation.from === file),
      `${rule} did not fire on ${file}`,
    )
})
