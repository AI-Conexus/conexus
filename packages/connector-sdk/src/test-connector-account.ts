// The invented system again, now with tables of each account's own: notebooks, each with its sheets.
// The kit's tests and the adapter's use it wherever they need "a connector whose account has tables".
import type { AccountTable, Connector } from '@conexus/connector-sdk'
import {
  defineConnector,
  defineOperation,
  defineTables,
  get,
  SourceTable,
  TableColumn,
} from '@conexus/connector-sdk'
import { z } from 'zod'
import { armazem, Listed } from './test-connector.ts'
import { reading } from './test-connector-reading.ts'

const Places = z.object({ places: z.array(z.string()), next: z.string().nullable() })

const cadernos = defineOperation({
  id: 'cadernos',
  class: 'read',
  subject: 'cadastros',
  idempotent: true,
  summary: { 'pt-BR': 'Lista os cadernos da conta.', en: "Lists the account's notebooks." },
  label: { 'pt-BR': 'Cadernos', en: 'Notebooks' },
  input: z.object({ after: z.string().optional() }),
  output: Places,
  probe: (): { after?: string } => ({}),
  request: (input) => get('/cadernos', { after: input.after }),
  answer: reading(Places),
})

const Sheets = z.object({
  tables: z.array(
    z.object({
      id: SourceTable,
      name: z.string(),
      path: z.tuple([z.string(), z.string()]),
      input: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
    }),
  ),
})

const folhas = defineOperation({
  id: 'folhas',
  class: 'read',
  subject: 'cadastros',
  idempotent: true,
  summary: { 'pt-BR': 'Lista as folhas de um caderno.', en: 'Lists the sheets of a notebook.' },
  label: { 'pt-BR': 'Folhas', en: 'Sheets' },
  input: z.object({ place: z.string() }),
  output: Sheets,
  probe: () => null,
  request: (input) => get(`/cadernos/${encodeURIComponent(input.place)}/folhas`),
  answer: reading(Sheets),
})

const Sheet = z.object({ caderno: z.string(), folha: z.string() })

const Columns = z.object({ columns: z.array(TableColumn), skipped: z.int().optional() })

const colunas = defineOperation({
  id: 'colunas',
  class: 'read',
  subject: 'cadastros',
  idempotent: true,
  summary: { 'pt-BR': 'Lê as colunas de uma folha.', en: 'Reads the columns of a sheet.' },
  label: { 'pt-BR': 'Colunas', en: 'Columns' },
  input: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  output: Columns,
  probe: () => null,
  request: (input) => get('/colunas', Sheet.parse(input)),
  answer: reading(Columns),
})

const linhas = defineOperation({
  id: 'linhas',
  class: 'read',
  subject: 'cadastros',
  idempotent: true,
  summary: { 'pt-BR': 'Lista as linhas de uma folha.', en: 'Lists the rows of a sheet.' },
  label: { 'pt-BR': 'Linhas', en: 'Rows' },
  input: Sheet.extend({ offset: z.int().min(0), limit: z.int().min(1).max(50) }),
  output: Listed,
  list: {
    paging: { kind: 'OFFSET', offset: 'offset', limit: 'limit', max: 50, ceiling: null },
    changed: null,
  },
  probe: () => ({ caderno: 'C1', folha: 'F1', offset: 0, limit: 5 }),
  request: (input) => get('/linhas', input),
  answer: reading(Listed),
})

function declarationOf(found: Pick<AccountTable, 'id' | 'name' | 'input'>) {
  return {
    name: found.id.toLowerCase(),
    label: { 'pt-BR': found.name, en: found.name },
    description: { 'pt-BR': 'Uma folha de um caderno.', en: 'A sheet of a notebook.' },
    group: 'cadastros',
    source: { kind: 'OPERATION', operation: linhas.id, input: found.input, id: found.id },
    key: ['linha'],
    mode: { kind: 'FULL' },
    deletes: { kind: 'WHOLE_READ' },
    history: false,
    columns: { kind: 'DISCOVERED', exclude: [] },
  } as const
}

const fixed = armazem.tables ?? { declared: [] }

export const caderno: Connector = defineConnector({
  ...armazem,
  id: 'caderno',
  name: 'Caderno',
  operations: [...armazem.operations, linhas],
  skill: {
    written: {
      content: '---\nname: conexus-caderno\ndescription: O caderno inventado.\n---\n# Caderno\n',
      references: {},
    },
  },
  tables: defineTables({
    ...fixed,
    account: {
      places: cadernos,
      tables: folhas,
      columns: colunas,
      pages: 5,
      declare(found) {
        const [table] = defineTables({ declared: [declarationOf(found)] }).declared
        if (table === undefined) throw new Error(`${found.id} declares no table`)
        return table
      },
    },
  }),
})
