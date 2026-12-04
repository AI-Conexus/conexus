// Defect: a page the site publishes writes a placeholder such as <name> outside code, and the
// reader gets an HTML tag or a link where the screen text should be.
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { check, removeChecked } from './test-check-docs.ts'

after(removeChecked)

/** What the check says about a published page with this body; the page sits outside docs/. */
function refusals(body: string): string[] {
  const run = check({
    'site/published.json': '["pages/*.md"]',
    'knowledge/llms.txt': '',
    'pages/page.md': `# Page\n\n${body}\n`,
  })
  return run.stderr.split('\n').filter((line) => line.startsWith('bare-angle'))
}

test('um marcador entre < e > fora de código é recusado', () => {
  assert.deepEqual(
    refusals('| Screen |\n| --- |\n| "Parada por <name> às <HH:MM>", "S · <connection>" |'),
    ['<name>', '<HH:MM>', '<connection>'].map((found) => `bare-angle: pages/page.md: ${found}`),
  )
})

test('numa tabela, uma crase solta não esconde o marcador da célula ao lado', () => {
  assert.deepEqual(refusals('| a | b |\n| --- | --- |\n| ` | <name> ` |'), [
    'bare-angle: pages/page.md: <name>',
  ])
})

test('código, comentário e link com endereço passam', () => {
  assert.deepEqual(
    refusals(
      'At `/c/<id>` and ``<name>``.\n\n```ts\nconst a: Array<name> = []\n```\n\n<!-- note -->\n\n<https://example.com> <a@example.com> \\<name> 1 < 2 [a link](page.md) https://example.com\n\n| a |\n| --- |\n| `x \\| <y>` |',
    ),
    [],
  )
})
