import assert from 'node:assert/strict'
import test from 'node:test'
import type { Connector } from '@conexus/connector-sdk'
import { defineOperation, OperationId } from '@conexus/connector-sdk'
import { z } from 'zod'
import { main } from '../scripts/check.ts'
import { contractJudged, removedJudged, treeAt, unversionedChanges } from '../scripts/contract.ts'
import { KIT } from '../scripts/requests.ts'
import { reportOf } from '../scripts/verdict.ts'
import { copying, paged, reading, TABLE } from './check-fixture.ts'
import { meuSistema } from './meu-sistema/definition.ts'

function changed(before: Connector, after: Connector): string[] {
  return unversionedChanges({ before, after })
}

test('a public contract changes only with a higher version', () => {
  const before = copying(meuSistema)
  const renamed = copying(reading({ id: OperationId.parse('outros') }), {
    ...TABLE,
    key: ['codigo'],
  })
  assert.deepEqual(changed(before, before), [])
  assert.deepEqual(changed(before, renamed), ['read registros', 'table registros', 'read outros'])
  assert.deepEqual(changed(before, { ...renamed, version: '1.1.0' }), [])
  assert.equal(changed(before, { ...renamed, version: '0.9.0' }).length, 3)
})

test('an API origin of the connector, added or moved, is part of the contract', () => {
  const before = { ...meuSistema, origins: { planilhas: 'https://planilhas.invalid' as const } }
  const moved = { ...meuSistema, origins: { planilhas: 'https://outra.invalid' as const } }
  assert.deepEqual(changed(meuSistema, before), ['origin planilhas'])
  assert.deepEqual(changed(before, moved), ['origin planilhas'])
  assert.deepEqual(changed(before, before), [])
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
  assert.deepEqual(changed(before, copying(meuSistema, { ...TABLE, columns })), ['table registros'])
  const marked = { ...TABLE, mode: { kind: 'FULL' as const }, history: true }
  assert.deepEqual(changed(before, copying(meuSistema, marked)), ['table registros'])
  function taking(limit: z.ZodType): Connector {
    return reading({ input: z.object({ limit }) })
  }
  assert.deepEqual(changed(taking(z.number()), taking(z.string())), ['read registros'])
})

test('a reworded label or description is not a new contract', () => {
  const reworded = { ...TABLE, label: { 'pt-BR': 'Outros', en: 'Others' } }
  assert.deepEqual(changed(copying(meuSistema), copying(meuSistema, reworded)), [])
})

test('a commit is read with its own SDK and compared, without checking it out', async (t) => {
  const printed: string[] = []
  t.mock.method(console, 'log', (line: string) => printed.push(line))
  const tree = await treeAt('HEAD')
  assert.ok(tree.connectors.some(({ id }) => id === 'sankhya'))
  tree.close?.()
  assert.equal(await main(['sankhya', '--at', 'HEAD', '--base', 'HEAD']), 0)
  assert.deepEqual(printed.slice(-1), [
    'connector-check, 1 connectors: red 0, to answer 0, not checked 2',
  ])
})

test("an output's shape, the read door, the login and a delete rule are part of the contract", () => {
  function answering(output: z.ZodType): Connector {
    return reading({ output })
  }
  assert.deepEqual(
    changed(
      answering(z.object({ linhas: z.array(z.string()) })),
      answering(z.object({ items: z.array(z.string()) })),
    ),
    ['read registros'],
  )
  const [registros] = meuSistema.operations
  assert.ok(registros)
  const door = defineOperation({ ...registros, id: 'porta', class: 'read' })
  assert.deepEqual(changed({ ...meuSistema, readDoor: { porta: door } }, meuSistema), [
    'door porta',
  ])
  const shared = {
    ...meuSistema,
    auth: { ...meuSistema.auth, credentialClass: 'SHAREABLE' as const },
  }
  assert.deepEqual(changed(meuSistema, shared), ['login'])
  const marked = { ...TABLE, deletes: { kind: 'MARKED' as const, column: 'id' } }
  assert.deepEqual(changed(copying(meuSistema), copying(meuSistema, marked)), ['table registros'])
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

test('what an app or a copy meets of a connector is its contract, field by field', () => {
  const [registros] = meuSistema.operations
  assert.ok(registros)
  for (const [after, name] of [
    [{ ...meuSistema, numbers: 'EXACT' }, 'numbers'],
    [{ ...meuSistema, perProject: 'one' }, 'perProject'],
    [{ ...meuSistema, origin: 'https://outra.meu-sistema.invalid' }, 'origin'],
    [{ ...meuSistema, account: { kind: 'none' } }, 'account'],
    [reading({ fixed: ['limit'] }), 'read registros'],
  ] satisfies [Connector, string][])
    assert.deepEqual(changed(meuSistema, after), [name])
  const filter = { ...paged(100).list, changed: { input: 'cursor', field: 'id' } }
  const list = { paging: { kind: 'NONE' as const }, ...filter }
  assert.deepEqual(changed(reading(paged(100)), reading({ list })), ['read registros'])
})

test('a connector gone since the base is named, and a new one keeps no contract', () => {
  const present = { connectors: [meuSistema], kit: KIT, folder: '' }
  const without = { connectors: [], kit: KIT, folder: '' }
  assert.deepEqual(reportOf(removedJudged(without, present)).lines, [
    'NOT CHECKED meu-sistema contract: meu-sistema is gone since the base: whether a company still uses it',
  ])
  assert.deepEqual(removedJudged(present, present), [])
  function saidOf(after: Connector, base?: typeof present): string {
    return reportOf(contractJudged(after, base)).lines.join('\n')
  }
  assert.match(saidOf(meuSistema, without), /OK contract: new: no contract to keep/)
  assert.match(saidOf(meuSistema), /NOT CHECKED contract: no --base given/)
  assert.match(saidOf(meuSistema, present), /NOT CHECKED contract: the answers of 1 operations/)
  assert.match(
    saidOf({ ...meuSistema, numbers: 'EXACT' }, present),
    /RED contract: changed with the version still 1.0.0: numbers/,
  )
})
