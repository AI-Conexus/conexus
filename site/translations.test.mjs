// Defect: adding a locale breaks the build, for instance because two categories of one sidebar share
// a translation key. Docusaurus only extracts the keys for another locale, so the English build is
// green. This runs the extraction into a scratch locale and removes it.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const SITE = import.meta.dirname
const SCRATCH = 'xx'

test('the site extracts its translations for another locale', () => {
  try {
    const run = spawnSync(
      join(SITE, 'node_modules/.bin/docusaurus'),
      ['write-translations', '--locale', SCRATCH],
      { cwd: SITE, encoding: 'utf8' },
    )
    assert.equal(run.status, 0, run.stdout + run.stderr)
  } finally {
    rmSync(join(SITE, 'i18n', SCRATCH), { recursive: true, force: true })
  }
})
