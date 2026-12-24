import assert from 'node:assert/strict'
import test from 'node:test'
import type { Connector } from '@conexus/connector-sdk'
import { defineOperation, get, OperationId } from '@conexus/connector-sdk'
import { z } from 'zod'
import { main } from '../scripts/check.ts'
import { treeAt, unversionedChanges } from '../scripts/contract.ts'
import { copying, reading, TABLE } from './check-fixture.ts'
import { meuSistema } from './meu-sistema/definition.ts'

test('a public contract changes only with a higher version', () => {
  const before = copying(meuSistema)
  const renamed = copying(reading({ id: OperationId.parse('outros') }), {
    ...TABLE,
    key: ['codigo'],
  })
  assert.deepEqual(unversionedChanges(before, before), [])
  assert.deepEqual(unversionedChanges(before, renamed), [
    'read registros',
    'table registros',
    'read outros',
  ])
  assert.deepEqual(unversionedChanges(before, { ...renamed, version: '1.1.0' }), [])
  assert.equal(unversionedChanges(before, { ...renamed, version: '0.9.0' }).length, 3)
})

test('a column, a delete rule or a field type is part of the contract', () => {
  const before = copying(meuSistema)
  const columns = {
    kind: 'DECLARED' as const,
    columns: [
      {
        name: 'id',
        type: 'text' as const,
        path: 'outro',
        description: { 'pt-BR': 'O', en: 'The' },
      },
    ],
  }
  assert.deepEqual(unversionedChanges(before, copying(meuSistema, { ...TABLE, columns })), [
    'table registros',
  ])
  const marked = { ...TABLE, mode: { kind: 'FULL' as const }, history: true }
  assert.deepEqual(unversionedChanges(before, copying(meuSistema, marked)), ['table registros'])
  function taking(limit: z.ZodType): Connector {
    return reading({ input: z.object({ limit }) })
  }
  assert.deepEqual(unversionedChanges(taking(z.number()), taking(z.string())), ['read registros'])
})

test('a reworded label or description is not a new contract', () => {
  const reworded = { ...TABLE, label: { 'pt-BR': 'Outros', en: 'Others' } }
  assert.deepEqual(unversionedChanges(copying(meuSistema), copying(meuSistema, reworded)), [])
})

test('a commit is read with its own SDK and compared, without checking it out', async (t) => {
  const printed: string[] = []
  t.mock.method(console, 'log', (line: string) => printed.push(line))
  const tree = await treeAt('HEAD')
  assert.ok(tree.connectors.some(({ id }) => id === 'sankhya'))
  tree.close?.()
  assert.equal(await main(['sankhya', '--at', 'HEAD', '--base', 'HEAD']), 0)
  assert.deepEqual(printed.slice(-1), [
    'connector-check, 1 connectors: red 0, to answer 0, not checked 1',
  ])
})

test("an output's shape, the read door, the login and a delete rule are part of the contract", () => {
  function answering(output: z.ZodType): Connector {
    return reading({ output })
  }
  assert.deepEqual(
    unversionedChanges(
      answering(z.object({ linhas: z.array(z.string()) })),
      answering(z.object({ items: z.array(z.string()) })),
    ),
    ['read registros'],
  )
  const [registros] = meuSistema.operations
  assert.ok(registros)
  const door = defineOperation({ ...registros, id: 'porta', class: 'read' })
  assert.deepEqual(unversionedChanges({ ...meuSistema, readDoor: { porta: door } }, meuSistema), [
    'door porta',
  ])
  const shared = { ...meuSistema, auth: { ...meuSistema.auth, credentialClass: 'SHAREABLE' } }
  assert.deepEqual(unversionedChanges(meuSistema, { ...shared, auth: shared.auth }), ['login'])
  const marked = { ...TABLE, deletes: { kind: 'MARKED' as const, column: 'id' } }
  assert.deepEqual(unversionedChanges(copying(meuSistema), copying(meuSistema, marked)), [
    'table registros',
  ])
})

test('an answer built by code has no shape to guard, and the check says so', async (t) => {
  const printed: string[] = []
  t.mock.method(console, 'log', (line: string) => printed.push(line))
  assert.equal(await main(['sankhya', '--base', 'HEAD']), 0)
  assert.match(
    printed.join('\n'),
    /NOT CHECKED contract: the answers of \d+ operations are built by code, their shape is not guarded; writes: lancarPedido/,
  )
})
