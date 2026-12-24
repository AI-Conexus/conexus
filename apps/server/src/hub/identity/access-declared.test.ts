// Defect: an operation ships with no declared access and nothing says so.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Operation } from '@conexus/hub-api'
import * as api from '@conexus/hub-api'
import { isDeclaredOperation } from '@conexus/hub-api'
import { z } from 'zod'
import { ACTIONS } from './actions.ts'

/** The operations still to declare. `scripts/access-not-declared.ts` writes it and only shrinks it. */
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
    'rode node scripts/access-not-declared.ts',
  )
})

test('todo acesso declarado é uma ação de membro da tabela', () => {
  const members = Object.entries(ACTIONS).flatMap(([name, { by }]) =>
    by === 'MEMBER' ? [name] : [],
  )
  assert.deepEqual(
    operations.filter(({ access }) => access !== undefined && !members.includes(access)),
    [],
  )
})
