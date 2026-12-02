import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { commit, git, processo, queueApproval, scope, workflow } from './ci-scope-lab.ts'

test('o scope lê o intervalo do push e só chama de documento o que a lista nomeia', () => {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-scope-'))
  try {
    git(dir, 'init', '-q')
    const base = commit(dir, { 'docs/a.md': 'a', 'scripts/s.ts': 's' })
    const documents = commit(dir, { 'docs/b.md': 'b', 'AGENTS.md': 'x' })
    assert.equal(scope(dir, 'push', base, documents), 'code=false')
    const mixed = commit(dir, { 'docs/c.md': 'c', 'scripts/s.ts': 'changed' })
    assert.equal(scope(dir, 'push', documents, mixed), 'code=true')
    assert.equal(scope(dir, 'push', '0'.repeat(40), mixed), 'code=true')
    git(dir, 'mv', 'scripts/s.ts', 'docs/s.md')
    const renamed = commit(dir, {})
    assert.equal(scope(dir, 'push', mixed, renamed), 'code=true')
    assert.equal(scope(dir, 'schedule', base, documents), 'code=true')
    assert.equal(scope(dir, 'merge_group', base, documents), 'code=false')
    assert.equal(scope(dir, 'merge_group', documents, mixed), 'code=true')
    assert.equal(scope(dir, 'merge_group', base, mixed, 'sankhya-docs'), 'run=false')
    const connector = commit(dir, { 'packages/connectors/a.ts': 'a' })
    assert.equal(scope(dir, 'merge_group', mixed, connector, 'sankhya-docs'), 'run=true')
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(`${dir}.output`, { force: true })
  }
})

test('o job site roda o build só quando muda o que o site lê', () => {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-scope-site-'))
  try {
    git(dir, 'init', '-q')
    let tip = commit(dir, { 'scripts/s.ts': 's' })
    function after(path: string, before = tip): string {
      tip = commit(dir, { [path]: path })
      return `${path} ${scope(dir, 'push', before, tip, 'site')}`
    }
    for (const path of [
      'site/sidebars.mjs',
      'knowledge/data/connectors.md',
      'packages/connectors/README.md',
      'VISION.md',
      'docs/architecture.md',
      'docs/explanation/conceito.md',
      'docs/explanation/mapa.md',
      'docs/explanation/jornadas.md',
      '.github/workflows/ci.yml',
    ])
      assert.equal(after(path), `${path} run=true`)
    for (const path of [
      'docs/guides/delivery.md',
      'docs/explanation/sync.md',
      'apps/web/src/main.tsx',
      'packages/connectors/src/index.ts',
      'packages/connectors/docs/README.md',
      'README.md',
      'apps/server/site/page.md',
    ])
      assert.equal(after(path), `${path} run=false`)
    assert.equal(after('apps/web/a.ts', '0'.repeat(40)), 'apps/web/a.ts run=true')
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(`${dir}.output`, { force: true })
  }
})

test('a fila lê o corpo do pull request pelo nome do ramo, e uma leitura que falha reprova', () => {
  function ref(name: string): string {
    return `gh-readonly-queue/main/${name}-${'a'.repeat(40)}`
  }
  const read = queueApproval(ref('pr-1731'), 'Cartão: docs/steps/x.md')
  assert.equal(read.code, 0)
  assert.match(read.stdout, /npm run approval -- --base basesha body=Cartão: docs\/steps\/x\.md/)
  assert.notEqual(queueApproval(ref('pr-1731'), null).code, 0)
  assert.notEqual(queueApproval(ref('sem-numero'), 'x').code, 0)
  assert.notEqual(queueApproval(`gh-readonly-queue/main/pr-1731-${'a'.repeat(7)}`, 'x').code, 0)
})

test('a fila de merge dispara os dois checks exigidos e o processo congela o método numa etapa só', () => {
  for (const file of [workflow, processo])
    assert.deepEqual(file.on.merge_group, { types: ['checks_requested'] })
  assert.equal(processo.jobs.processo?.permissions?.['pull-requests'], 'read')
  const freeze = processo.jobs.processo?.steps.filter((step) =>
    /method-freeze/.test(step.run ?? ''),
  )
  assert.equal(freeze?.length, 1)
  assert.equal(freeze?.[0]?.if, "github.event_name != 'push'")
  assert.match(freeze?.[0]?.env?.BASE ?? '', /merge_group\.base_sha/)
})
