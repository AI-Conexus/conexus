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
    function code(before: string): string | undefined {
      return scope(dir, before).split('\n')[0]
    }
    const base = commit(dir, { 'docs/a.md': 'a', 'scripts/s.ts': 's' })
    const documents = commit(dir, { 'docs/b.md': 'b', 'AGENTS.md': 'x' })
    assert.equal(code(base), 'code=false')
    const mixed = commit(dir, { 'docs/c.md': 'c', 'scripts/s.ts': 'changed' })
    assert.equal(code(documents), 'code=true')
    git(dir, 'mv', 'scripts/s.ts', 'docs/s.md')
    commit(dir, {})
    assert.equal(code(mixed), 'code=true')
    git(dir, 'checkout', '-q', '--orphan', 'unrelated')
    commit(dir, { 'docs/d.md': 'd' })
    assert.equal(
      scope(dir, base),
      'code=true\nserver=true\nweb=true\nextraction=true\nimage=true\nconnectors=true',
    )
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
      'docs/start.md',
      'docs/glossary.md',
      'docs/tutorials/first-change.md',
      'docs/guides/delivery.md',
      'docs/decisions/access/0001-x.md',
      'docs/how-to/hub-mail.md',
      'docs/reference/stack.md',
      '.github/workflows/ci.yml',
    ])
      assert.equal(after(path), `${path} run=true`)
    for (const path of [
      'docs/product/rascunho.md',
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
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(`${dir}.output`, { force: true })
  }
})

test('uma base igual ao HEAD, a de quem chama a CI, liga todas as áreas e o site', () => {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-scope-full-'))
  try {
    git(dir, 'init', '-q')
    const tip = commit(dir, { 'docs/a.md': 'a' })
    assert.equal(
      scope(dir, tip),
      'code=true\nserver=true\nweb=true\nextraction=true\nimage=true\nconnectors=true',
    )
    assert.equal(scope(dir, tip, 'site'), 'run=true')
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(`${dir}.output`, { force: true })
  }
})

test('o CI não roda no push, e o processo congela o método numa etapa só, fora do push', () => {
  assert.deepEqual(Object.keys(workflow.on), ['pull_request', 'merge_group', 'workflow_call'])
  assert.deepEqual(Object.keys(processo.on), ['pull_request', 'merge_group', 'push'])
  const freeze = processo.jobs.processo?.steps.filter((step) =>
    /method-freeze/.test(step.run ?? ''),
  )
  assert.equal(freeze?.length, 1)
  assert.equal(freeze?.[0]?.if, "github.event_name != 'push'")
  // The same base as CI's, which puts HEAD first for its callers; the process has none.
  assert.equal(freeze?.[0]?.env?.BASE, workflow.env?.BASE?.replace("inputs.full && 'HEAD' || ", ''))
})
