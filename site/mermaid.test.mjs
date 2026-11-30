// Defect: a mermaid block of a published page reaches the reader as code instead of a diagram.
// It reads what `npm run build` wrote. The theme draws in the browser, so the static page holds no
// diagram: the proof is the code block gone from the page and the theme's renderer in the scripts.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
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

test('os scripts do site levam o tema que desenha o diagrama', () => {
  const scripts = globSync('build/assets/js/*.js', { cwd: SITE })
  assert.ok(scripts.some((script) => read(script).includes('docusaurus-mermaid-container')))
})
