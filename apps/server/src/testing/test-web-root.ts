import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Lifetime } from '../infra/database/test-database-admin.ts'

/** What a test reads as the screens' page, which the Hub answers wherever the router shows a screen. */
export const TEST_PAGE = '<!doctype html><title>Conexus</title>'

/** A folder of built screens holding only `TEST_PAGE`, for a Hub that answers the page. */
export function testWebRoot(t: Lifetime): string {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-web-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'index.html'), TEST_PAGE)
  return dir
}
