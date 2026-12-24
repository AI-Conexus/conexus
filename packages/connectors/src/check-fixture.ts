// The template connector with one read or one table changed, and the facts of its invented source.
import assert from 'node:assert/strict'
import type { Connector } from '@conexus/connector-sdk'
import { defineTables } from '@conexus/connector-sdk'
import type { Facts } from '../scripts/facts.ts'
import { NO_FACTS } from '../scripts/facts.ts'
import { checkConnector } from '../scripts/rules.ts'
import { withToolFacts } from '../scripts/source.ts'
import { meuSistema } from './meu-sistema/definition.ts'
import { ADDRESS, ORIGINS, openApi } from './openapi-fixture.ts'

export const TODAY = '2026-12-24'

export function factsOf(api = openApi(), routes = ['GET /registros']): Facts {
  return {
    ...withToolFacts(NO_FACTS, { api, address: ADDRESS, date: TODAY, routes }),
    origins: ORIGINS,
  }
}

const [registros] = meuSistema.operations
assert.ok(registros)
type Read = (typeof meuSistema.operations)[number]

export function reading(change: Partial<Read>): Connector {
  return { ...meuSistema, operations: [Object.assign({}, registros, change)] }
}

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

/** What the check says, one line each, without what it says of every read it can read: the answer. */
export async function said(
  connector: Connector,
  facts: Facts | undefined,
  today = TODAY,
): Promise<string[]> {
  const findings = await checkConnector(connector, facts, today)
  return findings
    .filter(({ what }) => !what.startsWith('the answer is not compared'))
    .map(({ level, where, what }) => `${level} ${where}: ${what}`)
}
