/*
 * Which orders a note that changed delivers. Invoicing writes the order item's delivered quantity and
 * the order's open mark by trigger, with no change date (TRG_INC_TGFVAR); the invoice is a new note
 * with its own DTALTER, and TGFVAR links it to the order it delivers.
 */
import type { ParentsCountInput, TableChildOf } from '@conexus/connector-sdk'
import {
  defineOperation,
  ParentsCountInput as ParentsCountInputSchema,
  ParentsInput as ParentsInputSchema,
} from '@conexus/connector-sdk'
import { z } from 'zod'
import { gatewayAnswer } from './answers.ts'
import { Counted, countedAnswer } from './copy-count.ts'
import { whole } from './copy-reads.ts'
import { literalOf } from './copy-where.ts'
import { pageQueryRequest, QueriedCells } from './door.ts'

/** The origin of every link whose note changed since the point, less a note's links to itself. */
function originsSql({ since, after }: ParentsCountInput): string {
  const where = [
    `C.DTALTER >= ${literalOf('timestamp', since)}`,
    'V.NUNOTAORIG <> V.NUNOTA',
    ...(after === null ? [] : [`V.NUNOTAORIG > ${literalOf('bigint', after)}`]),
  ]
  return `FROM TGFVAR V JOIN TGFCAB C ON C.NUNOTA = V.NUNOTA WHERE ${where.join(' AND ')}`
}

const PROBE = { since: '2026-01-01', after: null }

const Origins = z
  .object({ linhas: z.array(z.tuple([Counted.transform(String)])), completo: z.boolean() })
  .transform(({ linhas, completo }) => ({ keys: linhas.map(([key]) => key), completo }))

export const pedidosLigados = defineOperation({
  id: 'pedidosLigados',
  class: 'read' as const,
  subject: 'porta',
  idempotent: true,
  summary: {
    'pt-BR': 'Lê de que notas e pedidos vieram os itens das notas alteradas desde um momento.',
    en: 'Reads which invoices and orders the items of the invoices changed since a given moment came from.',
  },
  label: { 'pt-BR': 'Origens das notas alteradas', en: 'Origins of changed invoices' },
  input: ParentsInputSchema,
  output: z.object({ keys: z.array(z.string()) }),
  probe: () => ({ ...PROBE, limit: 1 }),
  request: (input) =>
    pageQueryRequest(
      `SELECT DISTINCT V.NUNOTAORIG ${originsSql(input)} ORDER BY V.NUNOTAORIG OFFSET 0 ROWS FETCH NEXT ${input.limit} ROWS ONLY`,
    ),
  answer: (answer) => whole(answer, gatewayAnswer(answer, QueriedCells.pipe(Origins))),
})

export const contarPedidosLigados = defineOperation({
  id: 'contarPedidosLigados',
  class: 'read' as const,
  subject: 'porta',
  idempotent: true,
  summary: {
    'pt-BR':
      'Conta as origens que a leitura das notas alteradas pede ao Sankhya, sem o limite dela.',
    en: 'Counts the origins that the read of changed invoices asks Sankhya for, without its limit.',
  },
  label: { 'pt-BR': 'Contagem das origens', en: 'Origin count' },
  input: ParentsCountInputSchema,
  output: z.object({ rows: z.int().min(0) }),
  probe: () => PROBE,
  request: (input) =>
    pageQueryRequest(`SELECT COUNT(DISTINCT V.NUNOTAORIG) AS N ${originsSql(input)}`),
  answer: countedAnswer,
})

/** A note or order, and its items, are read again when a note that came from it changed. */
export const ORDER_OF_A_LINKED_NOTE: TableChildOf = {
  column: 'NUNOTA',
  parents: { operation: pedidosLigados, count: contarPedidosLigados },
}
