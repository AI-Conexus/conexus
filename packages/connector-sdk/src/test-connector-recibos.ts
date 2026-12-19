// Receipts of the invented system: a list that answers only keys and a read of one receipt, for the
// tables that read each key by a detail.
import type { Connector, TableDetail } from '@conexus/connector-sdk'
import { defineConnector, defineOperation, defineTables, get, Rows } from '@conexus/connector-sdk'
import { z } from 'zod'
import { armazem, Listed, Page } from './test-connector.ts'
import { reading } from './test-connector-reading.ts'

/** A list that answers only each receipt's key; `recibo` reads one receipt whole. Neither is one of `armazem`'s operations: a test adds both with the table that reads them. */
export const recibos = defineOperation({
  id: 'recibos',
  class: 'read',
  subject: 'vendas',
  idempotent: true,
  summary: { 'pt-BR': 'Lista as chaves dos recibos.', en: 'Lists the keys of the receipts.' },
  label: { 'pt-BR': 'Recibos', en: 'Receipts' },
  input: Page,
  output: Listed,
  list: {
    paging: { kind: 'OFFSET', offset: 'offset', limit: 'limit', max: 50, ceiling: null },
    changed: null,
  },
  probe: (): z.infer<typeof Page> => ({ offset: 0, limit: 5 }),
  request: (input) => get('/recibos', { offset: input.offset, limit: input.limit }),
  answer: reading(Listed),
})

const Receipt = z
  .object({ recibo: z.record(z.string(), z.unknown()) })
  .transform(({ recibo }) => Rows.parse({ linhas: [recibo], temMais: false }))

const ReceiptKey = z.object({ id: z.string().regex(/^[a-z0-9]+$/) })

export const recibo = defineOperation({
  id: 'recibo',
  class: 'read',
  subject: 'vendas',
  idempotent: true,
  summary: { 'pt-BR': 'Lê um recibo inteiro.', en: 'Reads one whole receipt.' },
  label: { 'pt-BR': 'Recibo', en: 'Receipt' },
  input: ReceiptKey,
  output: Receipt,
  from: ['recibos'],
  probe: (earlier) => {
    const listed = Rows.safeParse(earlier.get(recibos.id))
    const id = listed.success ? listed.data.linhas[0]?.id : undefined
    return typeof id === 'string' ? { id } : null
  },
  request: (input) => get(`/recibos/${input.id}`),
  answer: reading(Receipt),
})

const LinesPage = Page.omit({ changedFrom: true }).extend(ReceiptKey.shape)

/** The lines of one receipt, a list of its own paged by offset: a detail that answers a list per key. */
export const linhasRecibo = defineOperation({
  id: 'linhasRecibo',
  class: 'read',
  subject: 'vendas',
  idempotent: true,
  summary: { 'pt-BR': 'Lista as linhas de um recibo.', en: 'Lists the lines of one receipt.' },
  label: { 'pt-BR': 'Linhas do recibo', en: 'Receipt lines' },
  input: LinesPage,
  output: Listed,
  list: {
    paging: { kind: 'OFFSET', offset: 'offset', limit: 'limit', max: 2, ceiling: null },
    changed: null,
  },
  from: ['recibos'],
  probe: (earlier) => {
    const listed = Rows.safeParse(earlier.get(recibos.id))
    const id = listed.success ? listed.data.linhas[0]?.id : undefined
    return typeof id === 'string' ? { id, offset: 0, limit: 2 } : null
  },
  request: (input) =>
    get(`/recibos/${input.id}/linhas`, { offset: input.offset, limit: input.limit }),
  answer: reading(Listed),
})

export const RECEIPT_DETAIL: TableDetail = {
  operation: recibo,
  input: 'id',
  field: 'id',
  skips: [404],
}

/** The invented connector with a table whose list answers only keys, each read whole by `recibo`. */
export function withReceipts(detail: TableDetail = RECEIPT_DETAIL): Connector {
  const tables = armazem.tables
  if (tables === undefined) throw new Error('armazem declares its tables')
  return defineConnector({
    ...armazem,
    operations: [...armazem.operations, recibos, recibo],
    tables: defineTables({
      ...tables,
      declared: [
        ...tables.declared,
        {
          name: 'recibos',
          label: { 'pt-BR': 'Recibos', en: 'Receipts' },
          description: { 'pt-BR': 'Cada recibo inteiro.', en: 'Each whole receipt.' },
          group: 'vendas',
          source: { kind: 'OPERATION', operation: 'recibos', input: {}, detail },
          key: ['id'],
          mode: { kind: 'FULL' },
          history: false,
          deletes: { kind: 'WHOLE_READ' },
          columns: {
            kind: 'DECLARED',
            columns: [
              { name: 'id', type: 'text', description: null, path: 'id' },
              { name: 'valor', type: 'numeric', description: null, path: 'valor' },
              { name: 'emitido', type: 'timestamp', description: null, path: 'emitido' },
            ],
          },
        },
      ],
    }),
  })
}

/** The invented connector with a table of every line of every receipt: the list gives the receipts' keys, and each key's lines come in pages of its own. */
export function withReceiptLines(): Connector {
  const tables = armazem.tables
  if (tables === undefined) throw new Error('armazem declares its tables')
  return defineConnector({
    ...armazem,
    operations: [...armazem.operations, recibos, linhasRecibo],
    tables: defineTables({
      ...tables,
      declared: [
        ...tables.declared,
        {
          name: 'linhas',
          label: { 'pt-BR': 'Linhas', en: 'Lines' },
          description: { 'pt-BR': 'Cada linha de cada recibo.', en: 'Each line of each receipt.' },
          group: 'vendas',
          source: {
            kind: 'OPERATION',
            operation: 'recibos',
            input: {},
            detail: { operation: linhasRecibo, input: 'id', field: 'id', skips: [404] },
          },
          key: ['item'],
          mode: { kind: 'FULL' },
          history: false,
          deletes: { kind: 'WHOLE_READ' },
          columns: {
            kind: 'DECLARED',
            columns: [
              { name: 'item', type: 'text', description: null, path: 'item' },
              { name: 'qtd', type: 'bigint', description: null, path: 'qtd' },
              { name: 'nota', type: 'text', description: null, path: 'nota' },
            ],
          },
        },
      ],
    }),
  })
}
