// Defect: a link that leaves the site breaks the build or the reader, or a link between two
// published pages leaves the site.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { outsideLinks } from './outside-links.mjs'

const ROOT = resolve(import.meta.dirname, '..')
const REPOSITORY = 'https://github.com/o/r'

function published(path) {
  return path === 'docs/architecture.md'
}

function rewritten(url, type = 'link') {
  const node = { type, url }
  const transform = outsideLinks({ root: ROOT, published, repository: REPOSITORY })
  transform({ type: 'root', children: [node] }, { path: resolve(ROOT, 'docs/roadmap.md') })
  return node.url
}

test('um link para uma página publicada fica como está', () => {
  assert.equal(
    rewritten('architecture.md#1-introduction-and-goals'),
    'architecture.md#1-introduction-and-goals',
  )
})

test('um link para um arquivo fora do site abre no GitHub, com o fragmento', () => {
  const url = `${REPOSITORY}/blob/main/docs/guides/delivery.md#4-merge-and-use`
  assert.equal(rewritten('guides/delivery.md#4-merge-and-use'), url)
  assert.equal(rewritten('guides/delivery.md#4-merge-and-use', 'definition'), url)
})

test('um link para uma pasta fora do site abre a pasta no GitHub', () => {
  assert.equal(rewritten('decisions/'), `${REPOSITORY}/tree/main/docs/decisions`)
})

test('um link para o que não existe fica como está, e o build o recusa', () => {
  assert.equal(rewritten('guides/nao-existe.md'), 'guides/nao-existe.md')
})

test('um endereço, um caminho do site e uma âncora da página ficam como estão', () => {
  for (const url of ['https://example.com/a.md', '/docs/architecture/', '#secao']) {
    assert.equal(rewritten(url), url)
  }
})
