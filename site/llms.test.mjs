// Defect: llms.txt links a file the site does not serve, llms-full.txt leaves a published page out,
// or the writing rules of a folder are served. It reads what `npm run build` wrote.
import assert from 'node:assert/strict'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const BUILD = join(import.meta.dirname, 'build')
function read(path) {
  return readFileSync(join(BUILD, path), 'utf8')
}

function body(text) {
  return text.replace(/^---\n[\s\S]*?\n---\n/, '').trim()
}

/** The links of the index to what the site publishes: the repository section lists what it does not. */
function links() {
  const published = read('llms.txt')
    .split(/^(?=## )/m)
    .filter((section) => !section.startsWith('## In the repository, not on the site\n'))
    .join('')
  return [...published.matchAll(/\]\(\/([^)]+)\)/g)].map((match) => match[1])
}

test('cada link do llms.txt existe no build', () => {
  assert.ok(links().length > 0)
  assert.deepEqual(
    links().filter((path) => !existsSync(join(BUILD, path))),
    [],
  )
})

test('llms-full.txt tem o corpo de cada página do índice', () => {
  const full = read('llms-full.txt')
  assert.deepEqual(
    links().filter((path) => !full.includes(body(read(path)))),
    [],
  )
  assert.doesNotMatch(full, /^packages:$/m)
})

test('as regras de escrita não são servidas', () => {
  assert.deepEqual(globSync('**/AGENTS.md', { cwd: BUILD }), [])
})
