import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { described } from './test-check-docs.ts'

const SCRIPT = resolve(import.meta.dirname, 'check-docs.ts')
const dirs: string[] = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

const SERVER = 'apps/server/src/modules/lakehouse/ingestion/index.ts'
const CLEAN: Record<string, string> = {
  'AGENTS.md': 'Instructions.\n',
  'docs/guides/code.md': described('- **C1.** A rule.\n'),
  'docs/decisions/.keep': '',
  [SERVER]: '',
  'site/modules.json': '[{ "folder": "platform", "label": "Plataforma" }]',
}

function check(changes: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-docs-paths-'))
  dirs.push(dir)
  for (const [path, content] of Object.entries({ ...CLEAN, ...changes })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  return spawnSync('node', [SCRIPT, dir], { encoding: 'utf8', timeout: 120_000 })
}

function refused(changes: Record<string, string>, path: string, file: string) {
  const run = check(changes)
  assert.equal(run.status, 1, run.stdout)
  assert.ok(run.stderr.split('\n').includes(`path-missing: ${file}: ${path}`), run.stderr)
}

test('recusa path-missing: um caminho entre crases que nenhum arquivo tem', () => {
  refused(
    { 'AGENTS.md': 'See `conversation/turn-log.ts`.\n' },
    'conversation/turn-log.ts',
    'AGENTS.md',
  )
})

test('recusa path-missing: um caminho relativo ao documento que não existe', () => {
  refused(
    { 'docs/guides/code.md': described('- **C1.** A rule, see `../gone/x.ts`.\n') },
    '../gone/x.ts',
    'docs/guides/code.md',
  )
})

test('recusa path-missing: o caminho com linhas, depois de tiradas as linhas', () => {
  refused({ 'AGENTS.md': 'See `gone/x.ts:12-20,30`.\n' }, 'gone/x.ts', 'AGENTS.md')
})

test('recusa path-missing: um sufixo que não começa numa pasta', () => {
  refused({ 'AGENTS.md': 'See `ies/public.ts`.\n' }, 'ies/public.ts', 'AGENTS.md')
})

test('aceita o caminho que termina num arquivo, com ou sem pasta de cima e com linhas', () => {
  const run = check({
    'AGENTS.md':
      'See `ingestion/index.ts:12-20,30`, `modules/lakehouse/ingestion/index.ts` and `docs/guides/code.md`.\n',
  })
  assert.equal(run.status, 0, run.stderr)
})

test('aceita o caminho relativo ao documento que chega a um arquivo', () => {
  const run = check({
    'docs/guides/code.md': described(
      '- **C1.** A rule, see `../../apps/server/src/modules/lakehouse/ingestion/index.ts`.\n',
    ),
  })
  assert.equal(run.status, 0, run.stderr)
})

test('aceita o que não é do repositório: biblioteca, referência e app gerado', () => {
  const run = check({
    'AGENTS.md':
      'See `better-auth/dist/api/routes/session.mjs`, `@tanstack/query-core/src/mutation.ts`, `fastify/lib/request.js`, `mastracode/sdk/src/index.ts`, `apps/hub/src/builder/turn.ts` and `shared/operations.ts`.\n',
  })
  assert.equal(run.status, 0, run.stderr)
})

test('aceita o que um registro datado diz: ele nomeia o que foi ou será', () => {
  const run = check({
    'docs/decisions/platform/0001-x.md':
      '# 0001. X\n\nStatus: Accepted\n\nIt cites `conversation/turn-log.ts`.\n',
  })
  assert.equal(run.status, 0, run.stderr)
})

test('não lê caminho dentro de um bloco de código, de um glob nem de um marcador', () => {
  const run = check({
    'AGENTS.md':
      '```text\n`src/gone/in-a-fence.ts`\n```\n\nSee `src/<x>/gone.ts`, `src/*/gone.ts` and `{ linhas, temMais }`.\n',
  })
  assert.equal(run.status, 0, run.stderr)
})

test('recusa path-missing: uma pasta que nenhum arquivo tem, com ou sem barra final', () => {
  const gone = 'apps/server/src/modules/model-accounts'
  refused({ 'AGENTS.md': `See \`${gone}/\`.\n` }, `${gone}/`, 'AGENTS.md')
  refused({ 'AGENTS.md': `See \`${gone}\`.\n` }, gone, 'AGENTS.md')
})

test('recusa path-missing: no documento de um pacote, a pasta de outro pacote não responde', () => {
  refused(
    {
      'apps/server/AGENTS.md': 'See `features/model-accounts/`.\n',
      'apps/web/src/features/model-accounts/a.ts': '',
    },
    'features/model-accounts/',
    'apps/server/AGENTS.md',
  )
})

test('aceita a pasta que existe, a rota, o pacote e a construção', () => {
  const run = check({
    'AGENTS.md':
      'See `modules/lakehouse/ingestion/`, `apps/server/src`, `/apps/open`, `@conexus/contracts`, `apps/web/dist` and `origin/main`.\n',
    'apps/server/AGENTS.md': 'See `modules/lakehouse/ingestion/` and `apps/server/src/modules/`.\n',
  })
  assert.equal(run.status, 0, run.stderr)
})

test('recusa path-missing: a alternativa entre chaves que nenhum arquivo tem', () => {
  refused(
    { 'AGENTS.md': 'See `modules/lakehouse/{ingestion,copies}/index.ts`.\n' },
    'modules/lakehouse/copies/index.ts',
    'AGENTS.md',
  )
})

test('recusa package-missing: um nome @conexus que nenhum pacote tem, também entre chaves', () => {
  const run = check({
    'package.json': '{ "name": "conexus" }',
    'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
    'packages/contracts/package.json': '{ "name": "@conexus/contracts" }',
    'AGENTS.md': 'See `packages/{contracts}` and `@conexus/{contracts,hub-api}/x`.\n',
  })
  assert.equal(run.status, 1, run.stdout)
  assert.ok(run.stderr.includes('package-missing: AGENTS.md: @conexus/hub-api'), run.stderr)
  assert.ok(!run.stderr.includes('package-missing: AGENTS.md: @conexus/contracts'), run.stderr)
})

test('recusa boundary-rule-missing: a regra citada que o dependency-cruiser não tem', () => {
  const config = "module.exports = { forbidden: [{ name: 'platform-does-not-import-module' }] }\n"
  for (const text of [
    'The `platform-does-not-import-subject` rule refuses it.\n',
    '- A wall (`platform-does-not-import-subject` in\n  `.dependency-cruiser.cjs`).\n',
  ]) {
    const run = check({ '.dependency-cruiser.cjs': config, 'AGENTS.md': text })
    assert.equal(run.status, 1, run.stdout)
    assert.ok(
      run.stderr.includes('boundary-rule-missing: AGENTS.md: platform-does-not-import-subject'),
      run.stderr,
    )
  }
  const run = check({
    '.dependency-cruiser.cjs': config,
    'AGENTS.md':
      'The `platform-does-not-import-module` rule [dependency-cruiser].\n\nA skill, `aws-sdk-usage`.\n',
  })
  assert.equal(run.status, 0, run.stderr)
})
