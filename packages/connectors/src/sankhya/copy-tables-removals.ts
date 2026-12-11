import type { Row } from './copy-tables-fiscal.ts'
import { changed, FULL } from './copy-tables-fiscal.ts'

/**
 * Who deleted and from which machine, which the lake never takes. Sankhya's delete triggers fill them
 * from the session (`TRG_DLT_TGFCAB.SQL:295-299,332-337`).
 */
const WHO_DELETED = ['NT_USERNAME', 'HOSTNAME', 'PROGRAMA', 'CODUSU'] as const

/**
 * A list Sankhya's own delete trigger writes. `DHEXCLUSAO` is its `SYSDATE` on insert and nothing
 * updates it, and one key can be deleted twice (`TRG_DLT_TGFITE.SQL:481`), so it ends the key.
 */
function deletions(
  of: Readonly<{ table: string; key: readonly string[]; exclude: readonly string[] }>,
) {
  return {
    key: [...of.key, 'DHEXCLUSAO'],
    mode: changed('DHEXCLUSAO', false),
    exclude: of.exclude,
    removes: { table: of.table, key: of.key },
  }
}

/** What left the notes and the finance: Sankhya's cancellations and the three lists its delete triggers write. */
export const REMOVAL_TABLES: readonly Row[] = [
  {
    name: 'notas_canceladas',
    label: { 'pt-BR': 'Notas canceladas', en: 'Cancelled invoices' },
    description: {
      'pt-BR':
        'Cada nota confirmada que foi cancelada no Sankhya, com a data e o motivo do cancelamento.',
      en: 'Each confirmed invoice that was cancelled in Sankhya, with the date and the reason for the cancellation.',
    },
    group: 'vendas',
    table: 'TGFCAN',
    // TGFCAN's primary key as the dictionary states it: http://swagger.sankhya.com.br/tabelas/TGFCAN.html
    key: ['NUMNOTA', 'CODEMP', 'SERIENOTA', 'DTNEG', 'CODMAQ'],
    mode: FULL,
  },
  {
    name: 'notas_excluidas',
    label: { 'pt-BR': 'Notas excluídas', en: 'Deleted invoices' },
    description: {
      'pt-BR':
        'Cada nota confirmada que saiu do Sankhya, cancelada ou excluída, com a data. Ela sai de Notas e pedidos na rodada seguinte.',
      en: 'Each confirmed invoice that left Sankhya, cancelled or deleted, with the date. It leaves Invoices and orders on the next run.',
    },
    group: 'vendas',
    table: 'TGFCAB_EXC',
    ...deletions({ table: 'notas', key: ['NUNOTA'], exclude: WHO_DELETED }),
  },
  {
    name: 'notas_itens_excluidos',
    label: { 'pt-BR': 'Itens excluídos', en: 'Deleted items' },
    description: {
      'pt-BR':
        'Cada item tirado de uma nota confirmada no Sankhya, com a data. Ele sai de Itens das notas na rodada seguinte.',
      en: 'Each item removed from a confirmed invoice in Sankhya, with the date. It leaves Invoice items on the next run.',
    },
    group: 'vendas',
    table: 'TGFITE_EXC',
    ...deletions({
      table: 'notas_itens',
      key: ['NUNOTA', 'SEQUENCIA'],
      exclude: [...WHO_DELETED, 'USUARIO'],
    }),
  },
  {
    name: 'financeiro_excluido',
    label: { 'pt-BR': 'Títulos excluídos', en: 'Deleted bills' },
    description: {
      'pt-BR':
        'Cada título real excluído do financeiro do Sankhya, com a data. Ele sai de Financeiro na rodada seguinte.',
      en: "Each real bill deleted from Sankhya's financials, with the date. It leaves Financials on the next run.",
    },
    group: 'financeiro',
    table: 'TGFFIN_EXC',
    ...deletions({ table: 'financeiro', key: ['NUFIN'], exclude: WHO_DELETED }),
  },
]
