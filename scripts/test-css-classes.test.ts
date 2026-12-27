import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { z } from 'zod'
import { biomeLint, ROOT, removePlanted } from './test-rules.ts'

after(removePlanted)

/** The class assertions of the listed files today. It only goes down. */
const CEILING = 36

function refusedLines(path: string, body: string[]) {
  const run = biomeLint({ [path]: `${body.join('\n')}\n` })
  return [...run.output.matchAll(/^apps\/\S+:(\d+):\d+ plugin/gm)].map(([, line]) => line)
}

test('R9.c: Biome refuses reading a CSS class in a web test', () => {
  const lines = refusedLines('apps/web/src/features/a/a.test.tsx', [
    "expect(button.className).toContain('lit')",
    "expect(frame?.className).not.toContain('w-phone')",
    "expect(label.classList.contains('truncate')).toBe(true)",
    "expect(button).toHaveClass('lit')",
    "expect(button.getAttribute('aria-label')).toBe('Salvar')",
  ])
  assert.deepEqual(lines, ['1', '2', '3', '4'])
})

test('R9.c: a component that is not a test keeps its className', () => {
  const path = 'apps/web/src/features/a/a.tsx'
  assert.deepEqual(refusedLines(path, ['export const c = props.className']), [])
})

const Config = z.looseObject({
  overrides: z.array(
    z.looseObject({ includes: z.array(z.string()), plugins: z.array(z.string()).default([]) }),
  ),
})

test('the list of class assertions only shrinks: each listed file has one, the total holds', () => {
  const config = Config.parse(JSON.parse(readFileSync(join(ROOT, 'biome.json'), 'utf8')))
  const override = config.overrides.find((entry) =>
    entry.plugins.includes('./scripts/test-css-classes.grit'),
  )
  assert.ok(override)
  const listed = override.includes.filter((glob) => glob.startsWith('!')).map((g) => g.slice(1))
  // Planted under names the list does not hold, so the rule reads them.
  const planted = listed.map((file, at) => [
    `apps/web/src/listed/${at}.test.tsx`,
    readFileSync(join(ROOT, file), 'utf8'),
  ])
  const run = biomeLint(Object.fromEntries(planted))
  const found = [
    ...run.output.matchAll(/^apps\/web\/src\/listed\/(\d+)\.test\.tsx:\d+:\d+ plugin/gm),
  ]
  const clean = listed.filter((_, at) => !found.some(([, index]) => Number(index) === at))
  assert.deepEqual(clean, [], 'these files assert no class any more: take them off the list')
  assert.equal(found.length, CEILING, 'fewer: lower CEILING. More: assert what the person sees')
})
