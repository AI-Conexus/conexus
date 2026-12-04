import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { commit, git, processo, scope, workflow } from './ci-scope-lab.ts'

test('o scope só chama de documento o que a lista nomeia, e um diff que não se lê conta como código', () => {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-scope-'))
  try {
    git(dir, 'init', '-q')
    const base = commit(dir, { 'docs/a.md': 'a', 'scripts/s.ts': 's' })
    const documents = commit(dir, { 'docs/b.md': 'b', 'AGENTS.md': 'x' })
    assert.equal(scope(dir, base), 'code=false')
    const mixed = commit(dir, { 'docs/c.md': 'c', 'scripts/s.ts': 'changed' })
    assert.equal(scope(dir, documents), 'code=true')
    git(dir, 'mv', 'scripts/s.ts', 'docs/s.md')
    commit(dir, {})
    assert.equal(scope(dir, mixed), 'code=true')
    git(dir, 'checkout', '-q', '--orphan', 'unrelated')
    commit(dir, { 'docs/d.md': 'd' })
    assert.equal(scope(dir, base), 'code=true')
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
    function after(path: string): string {
      const base = tip
      tip = commit(dir, { [path]: path })
      return `${path} ${scope(dir, base, 'site')}`
    }
    for (const path of [
      'site/sidebars.mjs',
      'knowledge/data/connectors.md',
      'packages/connectors/README.md',
      'VISION.md',
      'docs/architecture.md',
      'docs/product/conceito.md',
      'docs/product/mapa.md',
      'docs/product/catalogo.md',
      'docs/product/movimento.md',
      'docs/guides/delivery.md',
      'docs/decisions/access/0001-x.md',
      'docs/how-to/hub-mail.md',
      'docs/reference/stack.md',
      '.github/workflows/ci.yml',
    ])
      assert.equal(after(path), `${path} run=true`)
    for (const path of [
      'docs/product/jornadas.md',
      'docs/product/telas.md',
      'apps/web/src/main.tsx',
      'packages/connectors/src/index.ts',
      'packages/connectors/docs/README.md',
      'README.md',
      'apps/server/site/page.md',
    ])
      assert.equal(after(path), `${path} run=false`)
    git(dir, 'checkout', '-q', '--orphan', 'unrelated')
    commit(dir, { 'apps/web/a.ts': 'a' })
    assert.equal(scope(dir, tip, 'site'), 'run=true')

    const before = commit(dir, { 'scripts/s.ts': 'again' })
    commit(dir, { 'packages/connectors/a.ts': 'a' })
    assert.equal(scope(dir, before, 'sankhya-docs'), 'run=true')
    const connector = git(dir, 'rev-parse', 'HEAD')
    commit(dir, { 'apps/server/a.ts': 'a' })
    assert.equal(scope(dir, connector, 'sankhya-docs'), 'run=false')
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(`${dir}.output`, { force: true })
  }
})

test('o CI roda só no pull request, e o processo congela o método numa etapa só, fora do push', () => {
  assert.deepEqual(Object.keys(workflow.on), ['pull_request'])
  assert.deepEqual(Object.keys(processo.on), ['pull_request', 'push'])
  const freeze = processo.jobs.processo?.steps.filter((step) =>
    /method-freeze/.test(step.run ?? ''),
  )
  assert.equal(freeze?.length, 1)
  assert.equal(freeze?.[0]?.if, "github.event_name != 'push'")
  assert.equal(freeze?.[0]?.env?.BASE, ['origin/${{', 'github.base_ref', '}}'].join(' '))
})
