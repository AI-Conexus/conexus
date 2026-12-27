import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { z } from 'zod'
import { spawnCommand } from './command.ts'
import { ROOT } from './test-rules.ts'

// The lint exempts a whole file, so without a count a listed file would take any new function above
// the limit: `pnpm run quality` reads only product code, not tests or their support files.

/** The functions above 15 in the listed files today. It only goes down. */
const CEILING = 34

const Config = z.looseObject({
  overrides: z.array(
    z.looseObject({
      includes: z.array(z.string()),
      linter: z
        .looseObject({
          rules: z
            .looseObject({ complexity: z.record(z.string(), z.unknown()).optional() })
            .optional(),
        })
        .optional(),
    }),
  ),
})

const Report = z.looseObject({
  diagnostics: z.array(
    z.looseObject({ message: z.string(), location: z.looseObject({ path: z.string() }) }),
  ),
})

function listedBy(folder: string): string[] {
  const config = Config.parse(JSON.parse(readFileSync(join(ROOT, folder, 'biome.json'), 'utf8')))
  return config.overrides
    .filter((entry) => entry.linter?.rules?.complexity?.noExcessiveCognitiveComplexity === 'off')
    .flatMap((entry) => entry.includes.map((file) => join(folder, file)))
}

test('R1.a: the complexity exceptions only shrink: each listed file has one, the total holds', () => {
  const listed = [...listedBy('.'), ...listedBy('apps/app-dispatcher')]
  const run = spawnCommand(
    join(ROOT, 'node_modules/.bin/biome'),
    [
      'lint',
      // Reports every score above 1, with no override.
      '--config-path=scripts/complexity.biome.json',
      '--only=complexity/noExcessiveCognitiveComplexity',
      '--reporter=json',
      '--max-diagnostics=none',
      ...listed,
    ],
    { cwd: ROOT, deadline: 60_000 },
  )
  const report = Report.parse(
    JSON.parse(run.output.slice(run.output.indexOf('{'), run.output.lastIndexOf('}') + 1)),
  )
  const above = report.diagnostics.filter(
    ({ message }) => Number(message.match(/complexity of (\d+)/)?.[1]) > 15,
  )
  const clean = listed.filter((file) => !above.some(({ location }) => location.path === file))
  assert.deepEqual(
    clean,
    [],
    'these files hold no function above 15 any more: take them off the list',
  )
  assert.equal(above.length, CEILING, 'fewer: lower CEILING. More: split the new function')
})
