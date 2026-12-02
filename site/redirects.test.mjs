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

for (const [from, to, status] of rules) {
  test(`${from} goes to ${to} with 301`, () => {
    assert.equal(status, '301')
    assert.ok(existsSync(`${BUILD}${to.replace(/^\/|\/$/g, '')}/index.html`), `${to} has no page`)
    const old = from.replace(/^\/|\/$/g, '')
    assert.ok(!existsSync(`${BUILD}${old}/index.html`), `${from} still has a page`)
    assert.ok(!existsSync(`${BUILD}${old}.html`), `${from} still has a page`)
  })
}
