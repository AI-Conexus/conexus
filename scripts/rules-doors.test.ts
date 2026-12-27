import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { plant, ROOT, removePlanted } from './test-rules.ts'

// The doors of the server (code C4, C8, testing T5): each rule refuses one planted file and
// accepts its lawful twin. The rest of the import law is planted in rules.test.ts.
after(removePlanted)

type Violation = { from: string; rule: { name: string } }

const PUBLIC = 'export const x = 1\n'
function importing(target: string): string {
  return `import { x } from '${target}'\nexport const y = x\n`
}

const SRC = 'apps/server/src'
const BAD: Record<string, [string, string]> = {
  'server-root-only-through-public': [`${SRC}/conversations-of.ts`, './modules/c/inner.ts'],
  'table-door-only-for-foreign-keys-and-schema': [
    `${SRC}/modules/a/join.ts`,
    '../b/public-schema.ts',
  ],
  // A folder inside a subject has no door of its own.
  'subject-only-through-public': [`${SRC}/modules/a/nested.ts`, '../b/mail/index.ts'],
  'agents-and-apps-reach-data-only-through-the-contract': [
    'packages/agents/src/builder/x.ts',
    '../../../../apps/server/src/modules/connectors/index.ts',
  ],
  'data-read-only-through-the-recorder': [`${SRC}/modules/data/other.ts`, './schema.ts'],
}
/** A schema gatherer outside the server takes no table door, though its name is the server's. */
const OUTSIDE_SCHEMA = 'packages/connectors/scripts/schema.ts'
const GOOD: Record<string, string> = {
  [`${SRC}/main.ts`]: './modules/b/index.ts',
  [`${SRC}/modules/a/mail.tsx`]: '../b/public-mail.tsx',
  [`${SRC}/modules/a/schema.ts`]: '../b/public-schema.ts',
  [`${SRC}/modules/a/ok.test.ts`]: '../b/test-thing.ts',
  [`${SRC}/modules/data/record.ts`]: './schema.ts',
}

let violations: Violation[] = []
before(() => {
  const files: Record<string, string> = {
    [`${SRC}/modules/b/index.ts`]: PUBLIC,
    [`${SRC}/modules/b/public-schema.ts`]: PUBLIC,
    [`${SRC}/modules/b/public-mail.tsx`]: PUBLIC,
    [`${SRC}/modules/b/mail/index.ts`]: PUBLIC,
    [`${SRC}/modules/b/test-thing.ts`]: PUBLIC,
    [`${SRC}/modules/c/inner.ts`]: PUBLIC,
    [`${SRC}/modules/connectors/index.ts`]: PUBLIC,
    [`${SRC}/modules/connectors/test-connections.ts`]: PUBLIC,
    [`${SRC}/modules/data/schema.ts`]: PUBLIC,
  }
  for (const [file, target] of [...Object.values(BAD), ...Object.entries(GOOD)]) {
    files[file] = importing(target)
  }
  files[OUTSIDE_SCHEMA] = importing('../../../apps/server/src/modules/b/public-schema.ts')
  const dir = plant(files)
  cpSync(join(ROOT, 'tsconfig.base.json'), join(dir, 'tsconfig.base.json'))
  const run = spawnSync(
    join(ROOT, 'node_modules/.bin/depcruise'),
    ['.', '--config', join(ROOT, '.dependency-cruiser.cjs'), '--output-type', 'json'],
    { cwd: dir, encoding: 'utf8', timeout: 120_000 },
  )
  violations = JSON.parse(run.stdout).summary.violations
})

for (const [rule, [file]] of Object.entries(BAD)) {
  test(`dependency-cruiser recusa ${rule} em ${file}`, () => {
    assert.ok(
      violations.some((violation) => violation.rule.name === rule && violation.from === file),
      `${rule} did not fire on ${file}; got ${JSON.stringify(violations.map((v) => `${v.rule.name} ${v.from}`))}`,
    )
  })
}

test(`dependency-cruiser recusa a porta de tabelas a ${OUTSIDE_SCHEMA}`, () => {
  assert.ok(
    violations.some(
      (violation) =>
        violation.rule.name === 'table-door-only-for-foreign-keys-and-schema' &&
        violation.from === OUTSIDE_SCHEMA,
    ),
  )
})

test('dependency-cruiser aceita a raiz, o schema.ts, a porta .tsx, o ajudante test-*.ts e a lista de migração do contrato', () => {
  assert.deepEqual(
    violations.filter((violation) => Object.hasOwn(GOOD, violation.from)),
    [],
  )
})

/** The files that still reach the data directly today: the list only shrinks, and a name that leaves leaves here in the same commit. */
const MIGRATION_TODAY: string[] = ['^packages/app-sdk/src/connectors\\.ts$']

function grown(listed: readonly string[]): string[] {
  return listed.filter((one) => !MIGRATION_TODAY.includes(one))
}

/** The rule's own list: the files its `pathNot` names one by one, wherever they sit; the tests and the test helpers are patterns. */
function listedToday(): string[] {
  const config = createRequire(import.meta.url)(join(ROOT, '.dependency-cruiser.cjs'))
  const rule = config.forbidden.find(
    (one: { name: string }) => one.name === 'agents-and-apps-reach-data-only-through-the-contract',
  )
  return rule.from.pathNot.filter((one: string) => !one.includes('.*'))
}

test('a lista de migração do contrato não cresce', () => {
  assert.deepEqual(grown(listedToday()), [])
  assert.deepEqual(grown(MIGRATION_TODAY.slice(1)), [], 'one name fewer passes')
})

test('um nome novo na lista falha', () => {
  const added = '^apps/server/src/modules/agents/tools/app-data/check\\.ts$'
  assert.deepEqual(grown([...MIGRATION_TODAY, added]), [added])
})
