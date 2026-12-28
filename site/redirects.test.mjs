// Defect: a retired address of the site redirects to a page the build does not have, or an address
// that still has a page is redirected away from it.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const BUILD = new URL('./build/', import.meta.url).pathname
const rules = readFileSync(`${BUILD}_redirects`, 'utf8')
  .split('\n')
  .filter((line) => line.trim() && !line.startsWith('#'))
  .map((line) => line.trim().split(/\s+/))

test('the build carries redirects', () => {
  assert.ok(rules.length > 0)
})

test('o endereço antigo do Construtor leva a Apps', () => {
  for (const from of ['/agents/builder/', '/knowledge/agents/builder/']) {
    assert.deepEqual(
      rules.find((rule) => rule[0] === from),
      [from, '/docs/explanation/apps/builder/', '301'],
    )
  }
})

for (const [from, to, status] of rules) {
  test(`${from} goes to ${to} with 301`, () => {
    assert.equal(status, '301')
    const served = to.endsWith('.md') ? to.slice(1) : `${to.replace(/^\/|\/$/g, '')}/index.html`
    assert.ok(existsSync(`${BUILD}${served}`), `${to} has no page`)
    const old = from.replace(/^\/|\/$/g, '')
    assert.ok(!existsSync(`${BUILD}${old}/index.html`), `${from} still has a page`)
    assert.ok(!existsSync(`${BUILD}${old}.html`), `${from} still has a page`)
  })
}
