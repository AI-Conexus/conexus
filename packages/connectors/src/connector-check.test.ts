import assert from 'node:assert/strict'
import test from 'node:test'
import type { Connector } from '@conexus/connector-sdk'
import { defineTables, get, OperationId } from '@conexus/connector-sdk'
import { z } from 'zod'
import { main } from '../scripts/check.ts'
import { treeAt, unversionedChanges } from '../scripts/contract.ts'
import type { Facts } from '../scripts/facts.ts'
import { NO_FACTS } from '../scripts/facts.ts'
import { checkConnector } from '../scripts/rules.ts'
import { withAgentFacts, withToolFacts } from '../scripts/source.ts'
import { meuSistema } from './meu-sistema/definition.ts'
import { ADDRESS, ORIGINS, openApi, REQUIRED, STATUS } from './openapi-fixture.ts'

const TODAY = '2026-12-24'

function factsOf(api = openApi(), routes = ['GET /registros']): Facts {
  return {
    ...withToolFacts(NO_FACTS, { api, address: ADDRESS, date: TODAY, routes }),
    origins: ORIGINS,
  }
}

const [registros] = meuSistema.operations
assert.ok(registros)
type TableDeclarationInput = Parameters<typeof defineTables>[0]['declared'][number]

type Read = (typeof meuSistema.operations)[number]

function reading(change: Partial<Read>): Connector {
  return { ...meuSistema, operations: [Object.assign({}, registros, change)] }
}

const TABLE: TableDeclarationInput = {
  name: 'registros',
  label: { 'pt-BR': 'Registros', en: 'Records' },
  description: { 'pt-BR': 'Cada registro.', en: 'Each record.' },
  group: 'registros',
  source: { kind: 'OPERATION', operation: 'registros', input: {} },
  key: ['id'],
  mode: { kind: 'FULL' },
  deletes: { kind: 'WHOLE_READ' },
  history: false,
  columns: {
    kind: 'DECLARED',
    columns: [
      { name: 'id', type: 'text', path: 'id', description: { 'pt-BR': 'O id', en: 'The id' } },
    ],
  },
}

function copying(connector: Connector, table: TableDeclarationInput = TABLE): Connector {
  return { ...connector, tables: defineTables({ declared: [table] }) }
}

function said(connector: Connector, facts: Facts | undefined, today = TODAY): string[] {
  return checkConnector(connector, facts, today).map(
    ({ level, where, what }) => `${level} ${where}: ${what}`,
  )
}

test('a connector that matches its source has nothing to say', () => {
  assert.deepEqual(said(meuSistema, factsOf()), [])
})

test('with no facts a connector is not checked, never green', () => {
  assert.deepEqual(said(meuSistema, undefined), ['NOT CHECKED connector: no facts.json'])
})

test('a route the source does not have is red', () => {
  const connector = reading({ request: () => get('/outros') })
  assert.deepEqual(said(connector, factsOf()), ['RED registros: GET /outros is not in facts.json'])
})

test('a part of the route left unfilled is red', () => {
  const connector = reading({ request: () => get('/registros/{id}') })
  assert.deepEqual(said(connector, factsOf()), [
    'RED registros: a route with a part left unfilled: /registros/{id}',
  ])
})

test('a parameter the source does not list is red, sent by the probe or only by a filter', () => {
  const Filter = z.object({ dono: z.string().optional() })
  // The probe names no owner: only the input with every field sends it.
  const connector = reading({
    input: Filter,
    request: (input) => get('/registros', { limit: 5, dono: Filter.parse(input).dono }),
  })
  assert.deepEqual(said(connector, factsOf()), [
    'RED registros: sends "dono", which the source does not list',
  ])
})

test('a required parameter not sent is red', () => {
  assert.deepEqual(said(meuSistema, factsOf(openApi([REQUIRED]))), [
    'RED registros: does not send the required "site"',
  ])
})

test('a list the source pages, read with no paging, is red', () => {
  const connector = reading({ list: { paging: { kind: 'NONE' }, changed: null } })
  assert.deepEqual(said(connector, factsOf()), [
    'RED registros: the source pages (limit, cursor) and the read declares no paging',
  ])
})

test('a page larger than the source allows is red', () => {
  const connector = reading({
    list: {
      paging: { kind: 'CURSOR', cursor: 'cursor', limit: 'limit', max: 500, start: {}, ttlMs: 1 },
      changed: null,
    },
  })
  assert.deepEqual(said(connector, factsOf()), [
    'RED registros: sends "limit" 500, over the source\'s maximum 100',
  ])
})

test('an address the scope card did not allow is red', () => {
  const facts = { ...factsOf(), origins: ['https://api.meu-sistema.invalid'] }
  assert.deepEqual(said(meuSistema, facts), [
    'RED connector: https://login.meu-sistema.invalid is not an address facts.json allows',
  ])
})

test('a default a table does not send is a question until facts.json answers it', () => {
  const facts = factsOf(openApi([STATUS]))
  assert.deepEqual(said(copying(meuSistema), facts), [
    'ASK table registros: "status" is not sent and the source defaults it to "ON"',
  ])
  const answered: Facts = {
    ...facts,
    answers: [{ table: 'registros', parameter: 'status', answer: 'gate-2', why: 'count it' }],
  }
  assert.deepEqual(said(copying(meuSistema), answered), [
    'ANSWERED table registros: "status": gate-2, count it',
  ])
})

test('a table read by the query door is not checked', () => {
  const table: TableDeclarationInput = { ...TABLE, source: { kind: 'TABLE', table: 'T' } }
  assert.deepEqual(said(copying(meuSistema, table), factsOf()), [
    'NOT CHECKED table registros: read by the query door, no facts',
  ])
})

test('facts by the agent alone, and what they leave out, stay unchecked', () => {
  const route = 'GET /registros'
  const excerpt = 'GET /registros lists the records'
  const facts = withAgentFacts(NO_FACTS, [{ route, says: { about: 'route' }, excerpt }], {
    address: ADDRESS,
    date: TODAY,
    document: { text: `<p>GET /registros lists the <b>records</b></p>` },
  })
  assert.deepEqual(said(meuSistema, { ...facts, origins: ORIGINS }), [
    'NOT CHECKED registros: GET /registros: facts by the agent only; open each excerpt',
    'NOT CHECKED registros: the source says nothing about "limit"',
    'NOT CHECKED registros: the source says nothing about "cursor"',
    'NOT CHECKED registros: the source shows no paging; the read declares CURSOR',
  ])
})

test('a source read too long ago is not checked', () => {
  assert.deepEqual(said(meuSistema, factsOf(), '2027-02-01'), [
    'NOT CHECKED registros: source read on 2026-12-24, over 35 days ago: run --check',
  ])
})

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
