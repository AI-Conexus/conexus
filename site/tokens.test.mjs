// Defect: a colour or a shadow of the docs site drifts from DESIGN.md, the one source of the brand's
// values, or a stylesheet writes a hex, rgb, hsl or oklch colour outside the tokens.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { load } from 'js-yaml'

function read(path) {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

const front = load(/^---\n([\s\S]*?)\n---/.exec(read('../DESIGN.md'))[1])
const css = globSync('src/css/*.css', { cwd: import.meta.dirname })
  .map((file) => read(`./${file}`))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '')
const TOKEN = /--cx-([\w-]+):([^;]+);/g

/** The same value as the two files may wrap or case it. */
function plain(value) {
  return value?.replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')').trim().toLowerCase()
}

/** DESIGN.md's value for one token: a colour with its dark pair, or a shadow. */
function expected(name) {
  const light = front.colors[name]
  if (light) return `light-dark(${light}, ${front.colors[`dark-${name}`]})`
  return front.shadows[name.replace(/^shadow-/, '')]
}

test('cada --cx-* das folhas de estilo é o valor do DESIGN.md com o mesmo nome', () => {
  const tokens = [...css.matchAll(TOKEN)]
  assert.ok(tokens.length > 0)
  for (const [, name, value] of tokens) {
    // A DESIGN.md shadow spells its ring out; the stylesheet reuses the ring's token.
    const written = value.replaceAll('var(--cx-ring)', front.shadows.ring)
    assert.equal(plain(written), plain(expected(name)), `--cx-${name}`)
  }
})

test('as folhas de estilo e a config não usam um --cx-* que nenhuma folha declara', () => {
  const declared = new Set([...css.matchAll(TOKEN)].map(([, name]) => name))
  const config = read('./docusaurus.config.mjs')
  const used = [
    ...[...(css + config).matchAll(/var\(--cx-([\w-]+)\)/g)].map(([, name]) => name),
    // The config's code colours are spelled by name alone.
    ...[...config.matchAll(/codeColor\('(\w+)'/g)].map(([, name]) => `code-${name}`),
  ]
  assert.deepEqual(
    used.filter((name) => !declared.has(name)),
    [],
  )
})

test('nenhuma folha de estilo escreve hex, rgb, hsl ou oklch fora dos tokens', () => {
  assert.doesNotMatch(css.replace(TOKEN, ''), /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(/i)
})
