import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { z } from 'zod'

const Catalog = z.record(z.string(), z.string())

function namespacesOf(language: string): string[] {
  return readdirSync(join(import.meta.dirname, language)).sort()
}

function catalog(language: string, file: string): Record<string, string> {
  return Catalog.parse(JSON.parse(readFileSync(join(import.meta.dirname, language, file), 'utf8')))
}

// A format after the name (`{{system, de}}`) is the language's own grammar, not another value.
function placeholders(text: string): string[] {
  return [...text.matchAll(/\{\{(\w+)(?:, \w+)?\}\}/g)].map((match) => match[1] ?? '').sort()
}

test('os dois idiomas têm os mesmos namespaces', () => {
  assert.deepEqual(namespacesOf('en'), namespacesOf('pt-BR'))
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
