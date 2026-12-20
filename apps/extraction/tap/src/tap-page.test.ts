// A PAGE read's place after a failure: an empty page short of the total serves no later round, as an offset does.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TableReadFailed } from '@conexus/connectors'
import { cursorLost } from './stops.ts'

function failed(code: string | null): TableReadFailed {
  return {
    kind: 'FAILED',
    code: 'COPY_SOURCE_UNREACHABLE',
    system: code === null ? null : { status: 200, code, message: null },
    waitMs: null,
    smaller: false,
    rows: null,
    bodyBytes: null,
  }
}

test('a page missing short of the total serves no later round; a source out of reach keeps the place', () => {
  const at = { kind: 'PAGE', offset: 20, rows: 10 } as const
  assert.equal(cursorLost(failed('PAGE_MISSING'), at), true)
  assert.equal(cursorLost(failed(null), at), false)
})
