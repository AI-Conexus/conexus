import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import {
  BAD_IMPORTS,
  biomeLint,
  importing,
  MASTRA_EE,
  PUBLIC,
  plant,
  ROOT,
  removePlanted,
} from './test-rules.ts'

after(removePlanted)

type Violation = { from: string; to: string; rule: { name: string } }

function cruise(dir: string): Violation[] {
  cpSync(join(ROOT, 'tsconfig.base.json'), join(dir, 'tsconfig.base.json'))
  mkdirSync(join(dir, 'node_modules/@conexus'), { recursive: true })
  symlinkSync(join(dir, 'packages/contracts'), join(dir, 'node_modules/@conexus/contracts'))
  symlinkSync(join(dir, 'packages/client'), join(dir, 'node_modules/@conexus/client'))
  symlinkSync(join(dir, 'packages/connectors'), join(dir, 'node_modules/@conexus/connectors'))
  // `@mastra/core` is a real, resolving package, so its ee files are reached by their resolved path;
  // `@mastra/editor` stays the bare case: it is not installed, and the import cannot resolve.
  mkdirSync(join(dir, 'node_modules/@mastra'), { recursive: true })
  symlinkSync(join(ROOT, 'node_modules/@mastra/core'), join(dir, 'node_modules/@mastra/core'))
  // Installed, as in the repository: the rule must see OpenTelemetry's packages resolved.
  symlinkSync(join(ROOT, 'node_modules/@opentelemetry'), join(dir, 'node_modules/@opentelemetry'))
  const run = spawnSync(
    join(ROOT, 'node_modules/.bin/depcruise'),
    ['.', '--config', join(ROOT, '.dependency-cruiser.cjs'), '--output-type', 'json'],
    { cwd: dir, encoding: 'utf8', timeout: 120_000 },
  )
  return JSON.parse(run.stdout).summary.violations
}

const GOOD_IMPORTS: Record<string, string> = {
  'apps/server/src/modules/a/ok.ts': '../b/index.ts',
  'apps/server/src/modules/a/ok.test.ts': './index.ts',
  'apps/server/src/infra/http/health.test.ts': './health.ts',
  'apps/server/src/main.test.ts': './main.ts',
  'apps/server/src/infra/database/database.ts': 'pg',
  'apps/server/src/infra/tracing/tracing-sdk.ts': '@opentelemetry/sdk-trace',
  'apps/server/src/infra/tracing/trace.ts': '@opentelemetry/api',
  'apps/server/src/infra/database/migrate.ts': 'drizzle-orm/node-postgres',
  'apps/server/src/infra/database/database.test.ts': '../../testing/test-database.ts',
  'apps/server/src/modules/a/ok2.test.ts': '../../testing/test-database.ts',
  'apps/web/src/components/ui/button.ts': '../../lib/hub.ts',
  'apps/web/src/components/ui/dialog.ts': '@base-ui/react/dialog',
  'apps/web/src/main.tsx': '@base-ui/react/csp-provider',
  'apps/web/src/routes/ok.ts': '../features/b/utils/inner.ts',
  // A pair of the allowed list of web subjects.
  'apps/web/src/features/catalog/utils/ok.ts': '../../connectors/api/queries.ts',
  // The one kind of file that stays at a subject's root.
  'apps/web/src/features/status/test-hub.ts': '../../lib/hub.ts',
  'apps/web/src/features/a/api/queries.ts': '@conexus/contracts',
  'apps/web/src/lib/hub.ts': '@conexus/client',
  'apps/web/src/routeTree.gen.ts': './lib/hub.ts',
  'apps/server/src/modules/agents/model-accounts/agent.ts': '@mastra/core/agent',
  'apps/server/src/modules/agents/mastra/index.ts': '@mastra/core/mastra',
  'apps/server/src/modules/agents/mastra/storage.test.ts': './index.ts',
  'packages/agents/src/e2b/builder-template.ts': 'e2b',
  'packages/agents/src/e2b/machines.ts': '@mastra/e2b',
  'packages/agents/src/builder/ok.test.ts': '../e2b/builder-template.ts',
  'apps/web/src/lib/mastra.ts': '@mastra/client-js',
  'apps/server/src/modules/connectors/executor.ts': '@conexus/connectors',
  'tests/e2e/live-hub.ts': '@conexus/connectors',
  'apps/extraction/tap/src/ok.ts': '@conexus/connectors',
  'apps/extraction/tap/src/ok.test.ts': '@conexus/connectors/testing',
  'apps/extraction/tap/src/test-ok.ts': '@conexus/connectors/testing',
}

/** A screen's text lives in the catalogs: no text file comes back to a subject's root. */
const TEXT_FILES_AT_A_SUBJECT_ROOT = [
  'apps/web/src/features/status/text.ts',
  'apps/web/src/features/status/lake-text.ts',
]

const CLIENT_IN_A_SCREEN = 'apps/web/src/features/lab/api/queries.ts'

const AGENT_REACHES_THE_HUB = 'packages/agents/src/builder/reaches-the-hub.ts'

/** The one way an app's SDK reads the kit: its types, from the calls entry. */
const TYPES_FROM_THE_KIT = 'packages/app-sdk/src/connectors.ts'

let violations: Violation[] = []
before(() => {
  const files: Record<string, string> = {
    'packages/contracts/package.json':
      '{"name":"@conexus/contracts","type":"module","exports":{".":"./src/index.ts"}}',
    'packages/contracts/src/index.ts': PUBLIC,
    'packages/connectors/package.json':
      '{"name":"@conexus/connectors","type":"module","exports":{".":"./src/index.ts","./calls":"./src/calls.ts","./testing":"./src/testing.ts"}}',
    'packages/connectors/src/index.ts': PUBLIC,
    'packages/connectors/src/calls.ts': PUBLIC,
    'packages/connectors/src/testing.ts': PUBLIC,
    'apps/extraction/tap/src/uses-double.ts': importing('@conexus/connectors/testing'),
  }
  for (const [file, target, extra] of Object.values(BAD_IMPORTS)) {
    files[file] = importing(target)
    Object.assign(files, extra)
  }
  files[TYPES_FROM_THE_KIT] =
    "import type { x } from '@conexus/connectors/calls'\nexport type y = typeof x\n"
  for (const [file, target] of Object.entries(GOOD_IMPORTS)) files[file] = importing(target)
  files[CLIENT_IN_A_SCREEN] = importing('@mastra/client-js')
  files[AGENT_REACHES_THE_HUB] = importing('../../../../apps/server/src/modules/a/index.ts')
  for (const [file, target] of Object.entries(MASTRA_EE)) files[file] = importing(target)
  for (const file of TEXT_FILES_AT_A_SUBJECT_ROOT) {
    files[file] = importing('../../lib/hub.ts')
  }
  for (const file of [
    'apps/server/src/modules/b/index.ts',
    'apps/server/src/infra/http/health.ts',
    'apps/server/src/main.ts',
    'apps/server/src/testing/test-database.ts',
    'apps/server/src/modules/a/index.ts',
    'apps/web/src/features/b/utils/inner.ts',
    'apps/web/src/features/connectors/api/queries.ts',
  ]) {
    files[file] ??= PUBLIC
  }
  files['apps/web/src/lib/hub.ts'] ??= PUBLIC
  violations = cruise(plant(files))
})

for (const [rule, [file]] of Object.entries(BAD_IMPORTS)) {
  test(`dependency-cruiser recusa ${rule}`, () => {
    assert.ok(
      violations.some((violation) => violation.rule.name === rule && violation.from === file),
      `${rule} did not fire on ${file}; got ${JSON.stringify(violations.map((v) => `${v.rule.name} ${v.from}`))}`,
    )
  })
}

test('dependency-cruiser recusa o cliente do Mastra numa tela fora de lib/mastra.ts', () => {
  assert.ok(
    violations.some(
      (violation) =>
        violation.rule.name === 'mastra-only-in-its-folder-and-model-accounts' &&
        violation.from === CLIENT_IN_A_SCREEN,
    ),
  )
})

for (const [file, target] of Object.entries(MASTRA_EE)) {
  test(`dependency-cruiser recusa no-mastra-ee em ${target}`, () => {
    assert.ok(
      violations.some(
        (violation) => violation.rule.name === 'no-mastra-ee' && violation.from === file,
      ),
      `no-mastra-ee did not fire on ${file}; got ${JSON.stringify(violations.map((v) => `${v.rule.name} ${v.from}`))}`,
    )
  })
}

for (const file of TEXT_FILES_AT_A_SUBJECT_ROOT) {
  test(`dependency-cruiser recusa o arquivo de texto ${file}`, () => {
    assert.ok(
      violations.some(
        (violation) => violation.rule.name === 'web-subject-shape' && violation.from === file,
      ),
      `web-subject-shape did not fire on ${file}`,
    )
  })
}

for (const client of ['ecs', 'sqs', 'ssm', 'athena']) {
  test(`dependency-cruiser recusa o cliente ${client} da AWS fora do adaptador`, () => {
    const file = `apps/server/src/modules/a/${client}.ts`
    assert.ok(
      violations.some(
        (violation) =>
          violation.rule.name === 'aws-sdk-only-in-the-aws-adapter' && violation.from === file,
      ),
      `aws-sdk-only-in-the-aws-adapter did not fire on ${file}`,
    )
  })
}

test('dependency-cruiser recusa o driver de PostgreSQL por outro caminho de importação', () => {
  assert.ok(
    violations.some(
      (violation) =>
        violation.rule.name === 'driver-only-in-the-database-modules' &&
        violation.from === 'apps/server/src/modules/a/mapper.ts',
    ),
  )
})

test('dependency-cruiser recusa os dublês do kit fora dos testes do adaptador', () => {
  assert.ok(
    violations.some(
      (violation) =>
        violation.rule.name === 'adapter-reads-only-the-kit-index' &&
        violation.from === 'apps/extraction/tap/src/uses-double.ts',
    ),
  )
})

test('dependency-cruiser recusa um agente que importa o Hub', () => {
  assert.ok(
    violations.some(
      (violation) =>
        violation.rule.name === 'program-imports-program-by-name' &&
        violation.from === AGENT_REACHES_THE_HUB,
    ),
  )
})

test('dependency-cruiser aceita as portas públicas', () => {
  const refused = violations.filter(
    (violation) =>
      Object.hasOwn(GOOD_IMPORTS, violation.from) || violation.from === TYPES_FROM_THE_KIT,
  )
  assert.deepEqual(refused, [])
})

const BIOME_BAD: Record<string, [string, string, string]> = {
  noDefaultExport: ['apps/server/src/modules/a/d.ts', 'export default function f() {}\n', 'style'],
  noProcessEnv: [
    'apps/server/src/modules/a/e.ts',
    'export const v = process.env.HUB_PORT\n',
    'style',
  ],
  noNonNullAssertion: ['apps/server/src/modules/a/n.ts', 'export const v = [1].at(0)!\n', 'style'],
  noExplicitAny: ['apps/server/src/modules/a/y.ts', 'export const v: any = 1\n', 'suspicious'],
  noEmptyBlockStatements: [
    'apps/server/src/modules/a/c.ts',
    'try {\n  JSON.parse("1")\n} catch {}\n',
    'suspicious',
  ],
  useConsistentFunctionStyle: [
    'apps/server/src/modules/a/f.ts',
    'export const f = () => 1\n',
    'nursery',
  ],
  noThisOutsideOfClass: [
    'apps/server/src/modules/a/t.ts',
    'export function f() {\n  return this\n}\n',
    'nursery',
  ],
  noUnsafeTypeAssertion: [
    'apps/server/src/modules/a/u.ts',
    'const x: unknown = 1\nexport const v = x as number\n',
    'nursery',
  ],
  useConsistentTypeDefinitions: [
    'apps/server/src/modules/a/i.ts',
    'export interface A {\n  a: string\n}\n',
    'style',
  ],
  useImportType: [
    'apps/server/src/modules/a/m.ts',
    "import { A } from './i.ts'\nexport const v: A = { a: '' }\n",
    'style',
  ],
  noRestrictedImports: [
    'apps/server/src/modules/a/r.test.ts',
    "import { test } from 'vitest'\ntest('x', () => {})\n",
    'style',
  ],
  noRestrictedGlobals: [
    'apps/web/src/features/a/q.ts',
    "export const v = fetch('/api/health')\n",
    'style',
  ],
  noInlineStyles: [
    'apps/web/src/components/ui/inline.tsx',
    'export const inline = <div style={{ color: "red" }} />\n',
    'nursery',
  ],
  noExcessiveLinesPerFunction: [
    'apps/server/src/modules/a/l.ts',
    `export function f() {\n${'  console.log(1)\n'.repeat(61)}}\n`,
    'complexity',
  ],
  noExcessiveLinesPerFile: [
    'apps/server/src/modules/a/z.ts',
    'export const a = 1\n'.repeat(301),
    'style',
  ],
}

let lint = ''
before(() => {
  const files: Record<string, string> = {}
  for (const [file, content] of Object.values(BIOME_BAD)) files[file] = content
  lint = biomeLint(files).output
})

for (const [rule, [file, , group]] of Object.entries(BIOME_BAD)) {
  test(`Biome recusa ${rule}`, () => {
    assert.ok(
      lint.includes(`${file}:`) &&
        new RegExp(`${file.replaceAll('.', '\\.')}:\\d+:\\d+ lint/${group}/${rule}`).test(lint),
      `${rule} did not fire on ${file}`,
    )
  })
}

test('Biome aceita classe em ui e style fora das peças próprias', () => {
  const run = biomeLint({
    'apps/web/src/components/ui/tokens.tsx':
      'export const tokens = <div className="text-text" />\n',
    'apps/web/src/lib/vendor.tsx': 'export const vendor = <div style={{ color: "red" }} />\n',
  })
  assert.equal(run.status, 0, run.output)
})

test('V23: o Biome recusa max-w-sm e w-2xl em apps/web/src, aceita min-w-48', () => {
  const run = biomeLint({
    'apps/web/src/components/ui/a.tsx': 'export const a = <p className="max-w-sm" />\n',
    'apps/web/src/components/ui/b.ts': `export const b = ['flex', \`w-2xl \${String(1)}\`]\n`,
    'apps/web/src/components/ui/c.tsx':
      'export const c = <p className="min-w-48 max-w-prose min-w-0" />\n',
  })
  const flagged = [
    ...run.output.matchAll(/^(apps\/web\/src\/components\/ui\/\w+\.tsx?):\d+:\d+ plugin/gm),
  ]
  assert.deepEqual(
    flagged.map(([, file]) => file),
    ['apps/web/src/components/ui/a.tsx', 'apps/web/src/components/ui/b.ts'],
    run.output,
  )
})
