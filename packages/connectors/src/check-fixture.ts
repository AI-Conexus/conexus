// The template connector with one read or one table changed, and the facts of its invented source.
import assert from 'node:assert/strict'
import type { Connector } from '@conexus/connector-sdk'
import { defineTables } from '@conexus/connector-sdk'
import type { Facts, Statement } from '../scripts/facts.ts'
import { NO_FACTS } from '../scripts/facts.ts'
import { checkConnector } from '../scripts/rules.ts'
import { withAgentFacts, withToolFacts } from '../scripts/source.ts'
import { reportOf } from '../scripts/verdict.ts'
import { meuSistema } from './meu-sistema/definition.ts'
import { ADDRESS, ORIGINS, openApi } from './openapi-fixture.ts'

export const TODAY = '2026-12-24'
export const ROUTE = 'GET /registros'

export function factsOf(api: Parameters<typeof withToolFacts>[1]['api'] = openApi()): Facts {
  return {
    ...withToolFacts(NO_FACTS, { api, address: ADDRESS, date: TODAY, routes: [ROUTE] }),
    origins: ORIGINS,
  }
}

type Said = Omit<Statement, 'route'>

/** `facts` with what an agent states, from a page that holds every excerpt. */
export function stating(facts: Facts, said: Said[]): Facts {
  const text = said.map(({ excerpt }) => excerpt).join('. ')
  const from = { address: ADDRESS, date: TODAY, document: { text } }
  return withAgentFacts(
    { ...facts, origins: ORIGINS },
    said.map((one) => ({ route: ROUTE, ...one })),
    from,
  )
}

const [registros] = meuSistema.operations
assert.ok(registros)
type Read = (typeof meuSistema.operations)[number]

export function reading(change: Partial<Read>): Connector {
  return { ...meuSistema, operations: [Object.assign({}, registros, change)] }
}

/** The paging of a read that sends `limit` and `cursor`, with its largest page. */
export function paged(max: number): Pick<Read, 'list'> {
  const paging = { kind: 'CURSOR' as const, cursor: 'cursor', limit: 'limit', max }
  return { list: { paging: { ...paging, start: {}, ttlMs: 1 }, changed: null } }
}
export const UNPAGED: Pick<Read, 'list'> = { list: { paging: { kind: 'NONE' }, changed: null } }

export type Table = Parameters<typeof defineTables>[0]['declared'][number]

export const TABLE: Table = {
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

export function copying(connector: Connector, table: Table = TABLE): Connector {
  return { ...connector, tables: defineTables({ declared: [table] }) }
}

/** The table with `input` in the read's own. */
export function tableSending(input: Record<string, string | number | boolean>): Table {
  return { ...TABLE, source: { kind: 'OPERATION', operation: 'registros', input } }
}

export async function lines(
  connector: Connector,
  facts: Facts | undefined,
  today = TODAY,
): Promise<string[]> {
  return reportOf(await checkConnector(connector, facts, today)).lines
}

/** What the check says is not right, without what it says of the template and its own source. */
export async function said(...asked: Parameters<typeof lines>): Promise<string[]> {
  const known = new Set(await lines(copying(meuSistema), factsOf()))
  return (await lines(...asked)).filter((line) => !(line.startsWith('OK') || known.has(line)))
}
