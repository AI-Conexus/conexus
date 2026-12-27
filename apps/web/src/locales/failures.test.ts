import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FAILURES } from '@conexus/contracts'
import english from './en/failures.json' with { type: 'json' }
import portuguese from './pt-BR/failures.json' with { type: 'json' }

const catalogs: Record<'en' | 'pt-BR', Record<string, string>> = {
  en: english,
  'pt-BR': portuguese,
}

function written(text: string): string {
  return text.replaceAll('{person}', '{{person}}').replaceAll('{operation}', '{{operation}}')
}

test('cada código de falha tem a sua frase nos dois idiomas, e a ação quando a linha tem uma', () => {
  for (const [code, row] of Object.entries(FAILURES)) {
    for (const [language, catalog] of Object.entries(catalogs)) {
      assert.ok(catalog[`${code}.phrase`], `${language} ${code}.phrase`)
      assert.equal(`${code}.action` in catalog, row.action !== '', `${language} ${code}.action`)
      if (row.action !== '') assert.ok(catalog[`${code}.action`], `${language} ${code}.action`)
    }
  }
})

test('o português da web é o da linha do contracts, letra por letra', () => {
  for (const [code, row] of Object.entries(FAILURES)) {
    assert.equal(catalogs['pt-BR'][`${code}.phrase`], written(row.phrase), `${code}.phrase`)
    if (row.action !== '') {
      assert.equal(catalogs['pt-BR'][`${code}.action`], written(row.action), `${code}.action`)
    }
  }
})
