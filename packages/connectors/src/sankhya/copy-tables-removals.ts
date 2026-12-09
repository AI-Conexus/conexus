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
    label: 'Notas canceladas',
    description:
      'Cada nota confirmada que foi cancelada no Sankhya, com a data e o motivo do cancelamento.',
    group: 'vendas',
    table: 'TGFCAN',
    // TGFCAN's primary key as the dictionary states it: http://swagger.sankhya.com.br/tabelas/TGFCAN.html
    key: ['NUMNOTA', 'CODEMP', 'SERIENOTA', 'DTNEG', 'CODMAQ'],
    mode: FULL,
  },
  {
    name: 'notas_excluidas',
    label: 'Notas excluídas',
    description:
      'Cada nota confirmada que saiu do Sankhya, cancelada ou excluída, com a data. Ela sai de Notas e pedidos na rodada seguinte.',
    group: 'vendas',
    table: 'TGFCAB_EXC',
    ...deletions({ table: 'notas', key: ['NUNOTA'], exclude: WHO_DELETED }),
  },
  {
    name: 'notas_itens_excluidos',
    label: 'Itens excluídos',
    description:
      'Cada item tirado de uma nota confirmada no Sankhya, com a data. Ele sai de Itens das notas na rodada seguinte.',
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
    label: 'Títulos excluídos',
    description:
      'Cada título real excluído do financeiro do Sankhya, com a data. Ele sai de Financeiro na rodada seguinte.',
    group: 'financeiro',
    table: 'TGFFIN_EXC',
    ...deletions({ table: 'financeiro', key: ['NUFIN'], exclude: WHO_DELETED }),
  },
]
