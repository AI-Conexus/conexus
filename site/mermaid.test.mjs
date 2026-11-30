// Defect: a mermaid block of a published page reaches the reader as code instead of a diagram.
// It reads what `npm run build` wrote and proves only that the code block is gone from the page. The
// theme draws in the browser, so the drawing itself is `site.browser.test.mjs`'s to prove.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'

const SITE = import.meta.dirname

function read(path) {
  return readFileSync(resolve(SITE, path), 'utf8')
}

test('o diagrama da página de arquitetura não sai como bloco de código', () => {
  assert.match(read('../docs/architecture.md'), /^```mermaid$/m)
  assert.doesNotMatch(read('build/docs/architecture/index.html'), /language-mermaid/)
})
