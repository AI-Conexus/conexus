import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

export const ROOT = resolve(import.meta.dirname, '..')
const dirs: string[] = []
export function removePlanted() {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
}

export function plant(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-rules-'))
  dirs.push(dir)
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  return dir
}

function biomeConfig(): string {
  const config = JSON.parse(readFileSync(join(ROOT, 'biome.json'), 'utf8'))
  delete config.vcs
  return JSON.stringify(config)
}

export function biomeLint(files: Record<string, string>) {
  const dir = plant({ 'biome.json': biomeConfig(), ...files })
  for (const grit of [
    'w25',
    'conexus-code',
    'neon-names',
    'library-shapes',
    'test-waits',
    'test-css-classes',
  ]) {
    cpSync(join(ROOT, `scripts/${grit}.grit`), join(dir, `scripts/${grit}.grit`))
  }
  const run = spawnSync(
    join(ROOT, 'node_modules/.bin/biome'),
    ['lint', '--colors=off', '--max-diagnostics=500', '.'],
    { cwd: dir, encoding: 'utf8', timeout: 120_000 },
  )
  return { status: run.status, output: run.stdout + run.stderr }
}

export const PUBLIC = 'export const x = 1\n'
export function importing(target: string): string {
  return `import { x } from '${target}'\nexport const y = x\n`
}
/** One planted file per dependency-cruiser rule: the file, what it imports, and the files that import needs. */
/** A bad import per enterprise file of Mastra, all refused by no-mastra-ee. */
export const MASTRA_EE = {
  'apps/server/src/modules/agents/model-accounts/ee-agent-builder.ts':
    '@mastra/core/agent-builder/ee',
  'apps/server/src/modules/agents/model-accounts/ee-auth.ts': '@mastra/core/auth/ee',
  'apps/server/src/modules/agents/model-accounts/ee-editor.ts': '@mastra/editor',
}

export const BAD_IMPORTS: Record<string, [string, string, Record<string, string>]> = {
  'no-circular': [
    'apps/server/src/infra/a.ts',
    './b.ts',
    { 'apps/server/src/infra/b.ts': importing('./a.ts') },
  ],
  'no-loose-file-in-a-subject': [
    'apps/server/src/modules/loose.ts',
    '../infra/config/config.ts',
    { 'apps/server/src/infra/config/config.ts': PUBLIC },
  ],
  'subject-only-through-public': [
    'apps/server/src/modules/a/x.ts',
    '../b/inner.ts',
    { 'apps/server/src/modules/b/inner.ts': PUBLIC },
  ],
  'web-subject-imports-only-allowed-subjects': [
    'apps/web/src/features/status/x.ts',
    '../identity/api/queries.ts',
    { 'apps/web/src/features/identity/api/queries.ts': PUBLIC },
  ],
  'subject-does-not-import-the-agents-settings': [
    'apps/server/src/modules/a/h.ts',
    '../../modules/agents/network/index.ts',
    { 'apps/server/src/modules/agents/network/index.ts': PUBLIC },
  ],
  'infra-does-not-import-subject': [
    'apps/server/src/infra/p.ts',
    '../modules/a/index.ts',
    { 'apps/server/src/modules/a/index.ts': PUBLIC },
  ],
  'platform-does-not-import-module': [
    'apps/server/src/platform/audit/x.ts',
    '../../modules/a/index.ts',
    { 'apps/server/src/modules/a/index.ts': PUBLIC },
  ],
  'program-imports-program-by-name': [
    'apps/web/src/features/a/w.ts',
    '../../../../../packages/contracts/src/index.ts',
    { 'packages/contracts/src/index.ts': PUBLIC },
  ],
  'test-enters-through-the-public-door': [
    'apps/server/src/modules/a/a.test.ts',
    './store.ts',
    { 'apps/server/src/modules/a/store.ts': PUBLIC },
  ],
  'infra-test-enters-through-its-own-file': [
    'apps/server/src/infra/http/access.test.ts',
    './http.ts',
    { 'apps/server/src/infra/http/http.ts': PUBLIC },
  ],
  'the-edit-piece-is-opened-for-the-route': [
    'apps/server/src/modules/a/opens.ts',
    '../../infra/edit/edit-open.ts',
    { 'apps/server/src/infra/edit/edit-open.ts': PUBLIC },
  ],
  'the-pieces-of-a-route-are-built-by-http': [
    'apps/server/src/modules/a/builds.ts',
    '../../infra/edit/write-piece.ts',
    { 'apps/server/src/infra/edit/write-piece.ts': PUBLIC },
  ],
  'driver-only-in-the-database-modules': [
    'apps/server/src/modules/a/store.ts',
    'pg',
    { 'apps/server/src/modules/a/mapper.ts': importing('drizzle-orm/node-postgres') },
  ],
  'neon-sdk-only-in-the-neon-adapter': ['apps/server/src/modules/a/vendor.ts', '@neon/sdk', {}],
  'neon-http-driver-only-in-its-adapters': [
    'apps/server/src/modules/a/http-driver.ts',
    '@neondatabase/serverless',
    {},
  ],
  // @mastra/core resolves (rules.test.ts links it), as a real import does: the cruise keeps Mastra's packages as leaves.
  'mastra-only-in-its-folder-and-model-accounts': [
    'apps/web/src/features/a/agent.ts',
    '@mastra/core/agent',
    {},
  ],
  'contracts-import-no-mastra': [
    'packages/contracts/src/mastra-in.ts',
    '@mastra/server/server-adapter',
    {},
  ],
  'mastra-only-through-index': [
    'apps/server/src/modules/a/m.ts',
    '../../modules/agents/mastra/storage.ts',
    { 'apps/server/src/modules/agents/mastra/storage.ts': PUBLIC },
  ],
  'agent-test-enters-through-its-folder': [
    'packages/agents/src/builder/x.test.ts',
    '../assistant/inner.ts',
    { 'packages/agents/src/assistant/inner.ts': PUBLIC },
  ],
  'e2b-only-in-the-machine': ['packages/agents/src/builder/sandbox.ts', 'e2b', {}],
  'tracing-sdk-only-in-its-adapter': [
    'apps/server/src/modules/a/spans.ts',
    // The piece the exporters send by: the least obvious way around the adapter.
    '@opentelemetry/otlp-exporter-base',
    {},
  ],
  'aws-sdk-only-in-the-aws-adapter': [
    'apps/server/src/modules/a/stacks.ts',
    '@aws-sdk/client-cloudformation',
    Object.fromEntries(
      ['ecs', 'sqs', 'ssm', 'athena'].map((client) => [
        `apps/server/src/modules/a/${client}.ts`,
        importing(`@aws-sdk/client-${client}`),
      ]),
    ),
  ],
  'connectors-kit-stands-alone': ['packages/connectors/src/x.ts', 'pg', {}],
  'connectors-kit-only-in-the-executor': [
    'apps/web/src/features/a/kit.ts',
    '@conexus/connectors',
    {},
  ],
  // Criterion 20 of the first-copy card: a connector's file and a connector's name, planted in the adapter.
  'adapter-reads-only-the-kit-index': [
    'apps/extraction/tap/src/read.ts',
    '../../../../packages/connectors/src/sankhya/definition.ts',
    { 'packages/connectors/src/sankhya/definition.ts': PUBLIC },
  ],
  'adapter-tests-read-the-kit-index-and-testing': [
    'apps/extraction/tap/src/test-read.ts',
    '../../../../packages/connectors/src/sankhya/definition.ts',
    { 'packages/connectors/src/sankhya/definition.ts': PUBLIC },
  ],
  'kit-doubles-only-in-tests': [
    'apps/server/src/modules/connectors/uses-double.ts',
    '../../../../../packages/connectors/src/testing.ts',
    { 'packages/connectors/src/testing.ts': PUBLIC },
  ],
  'adapter-names-no-connector': [
    'apps/extraction/tap/src/name.ts',
    '@conexus/connectors/hubspot',
    {},
  ],
  'app-reads-kit-types-only': ['packages/app-sdk/src/run.ts', '@conexus/connectors/calls', {}],
  'app-reads-only-the-kit-calls': [
    'packages/app-sdk/src/kit.ts',
    '@conexus/connectors',
    {
      'packages/app-sdk/src/kit.ts':
        "import type { x } from '@conexus/connectors'\nexport type y = typeof x\n",
    },
  ],
  'web-calls-the-client-only-from-hub': [
    'apps/web/src/features/a/calls.ts',
    '@conexus/client',
    {
      'packages/client/package.json':
        '{"name":"@conexus/client","type":"module","exports":{".":"./src/index.ts"}}',
      'packages/client/src/index.ts': PUBLIC,
    },
  ],
  'server-tree-shape': [
    'apps/server/src/hub/x.ts',
    '../modules/connectors/index.ts',
    { 'apps/server/src/modules/connectors/index.ts': PUBLIC },
  ],
  'web-tree-shape': [
    'apps/web/src/widgets/button.ts',
    '../lib/hub.ts',
    { 'apps/web/src/lib/hub.ts': PUBLIC },
  ],
  'base-ui-only-in-components-ui': [
    'apps/web/src/features/catalog/components/x.tsx',
    '@base-ui/react/dialog',
    {},
  ],
  'web-subject-shape': [
    'apps/web/src/features/status/loose.ts',
    '../../lib/hub.ts',
    { 'apps/web/src/lib/hub.ts': PUBLIC },
  ],
  // The newest support folder, config/ (W36): the places import no subject.
  'web-support-does-not-import-subject': [
    'apps/web/src/config/x.ts',
    '../features/identity/inner.ts',
    { 'apps/web/src/features/identity/inner.ts': PUBLIC },
  ],
  'access-reaches-no-owner': [
    'apps/server/src/modules/access/x.ts',
    '../lakehouse/ingestion/index.ts',
    { 'apps/server/src/modules/lakehouse/ingestion/index.ts': PUBLIC },
  ],
  'subject-does-not-reach-lake': [
    'apps/server/src/platform/projects/x.ts',
    '../../modules/lakehouse/ingestion/index.ts',
    { 'apps/server/src/modules/lakehouse/ingestion/index.ts': PUBLIC },
  ],
  'knowledge-reaches-platform-and-identity-only': [
    'apps/server/src/modules/ontology/versions/x.ts',
    '../../../modules/connectors/index.ts',
    { 'apps/server/src/modules/connectors/index.ts': PUBLIC },
  ],
  'describe-lists-only-through-access': [
    'apps/server/src/modules/data/catalog.ts',
    '../../modules/connectors/index.ts',
    { 'apps/server/src/modules/connectors/index.ts': PUBLIC },
  ],
}
