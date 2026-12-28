import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { z } from 'zod'
import { ARTICLES, PRONOUNS } from './articles.ts'

const Catalog = z.record(z.string(), z.string())

function namespacesOf(language: string): string[] {
  return readdirSync(join(import.meta.dirname, language)).sort()
}

function catalog(language: string, file: string): Record<string, string> {
  return Catalog.parse(JSON.parse(readFileSync(join(import.meta.dirname, language, file), 'utf8')))
}

// A known format after the name (`{{system, de}}`) is the language's own grammar, not another value,
// so only that is dropped: any other stays in the placeholder, which then matches none.
const FORMAT = new RegExp(`, (?:${Object.keys({ ...ARTICLES, ...PRONOUNS }).join('|')})$`)

function placeholders(text: string): string[] {
  const all = [...text.matchAll(/\{\{(.*?)\}\}/g)].map((match) =>
    (match[1] ?? '').replace(FORMAT, ''),
  )
  // A value a sentence says twice, as a name and its pronoun, is one value to fill.
  return [...new Set(all)].sort()
}

test('os dois idiomas têm os mesmos namespaces', () => {
  assert.deepEqual(namespacesOf('en'), namespacesOf('pt-BR'))
})

// The Lab has no screen yet; when it has one, its own words for an experiment are excepted here.
test('nenhum texto de tela diz rodada, que se chama execução', () => {
  for (const file of namespacesOf('pt-BR')) {
    for (const [key, text] of Object.entries(catalog('pt-BR', file))) {
      assert.doesNotMatch(text, /\brodadas?\b/i, `${file} ${key}`)
    }
  }
})

for (const file of namespacesOf('en')) {
  test(`${file}: as mesmas chaves e os mesmos valores a preencher, nenhum texto vazio`, () => {
    const english = catalog('en', file)
    const portuguese = catalog('pt-BR', file)
    assert.deepEqual(Object.keys(english).sort(), Object.keys(portuguese).sort())
    for (const [key, text] of Object.entries(english)) {
      const other = portuguese[key] ?? ''
      assert.notEqual(text.trim(), '', `en ${file} ${key}`)
      assert.notEqual(other.trim(), '', `pt-BR ${file} ${key}`)
      assert.deepEqual(placeholders(text), placeholders(other), `${file} ${key}`)
    }
  })
}

test('nenhum texto de tela diz Hub, que se chama Conexus', () => {
  for (const language of ['en', 'pt-BR']) {
    for (const file of namespacesOf(language)) {
      for (const [key, text] of Object.entries(catalog(language, file))) {
        assert.doesNotMatch(text, /\bhub\b/i, `${language} ${file} ${key}`)
      }
    }
  }
})
