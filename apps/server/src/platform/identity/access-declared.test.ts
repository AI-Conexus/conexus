// Defect: an operation ships with no declared access and nothing says so.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Operation } from '@conexus/contracts'
import * as api from '@conexus/contracts'
import { isDeclaredOperation } from '@conexus/contracts'
import { z } from 'zod'

/** The operations still to declare. `scripts/not-declared.ts` writes it and only shrinks it. */
const NOT_DECLARED = z
  .array(z.string())
  .parse(JSON.parse(readFileSync(join(import.meta.dirname, 'access-not-declared.json'), 'utf8')))

const operations = Object.values(api).flatMap((value): Operation[] =>
  isDeclaredOperation(value) ? [value] : [],
)
const bare = operations.filter(({ access }) => access === undefined).map(({ id }) => id)

test('toda operação declara o acesso no contrato, ou está na lista das que ainda faltam', () => {
  assert.deepEqual(
    bare.filter((id) => !NOT_DECLARED.includes(id)),
    [],
    'declare `access` no contrato e sirva a operação por `serveMember`',
  )
})

test('a lista das que faltam só diminui: nela não fica operação declarada nem que já saiu', () => {
  assert.deepEqual(
    NOT_DECLARED.filter((id) => !bare.includes(id)),
    [],
    'rode node scripts/not-declared.ts',
  )
})
