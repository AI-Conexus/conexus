import type { listNotifications } from '@conexus/contracts'
import { listTreatedTableRuns, readCompanyData } from '@conexus/contracts'
import type { z } from 'zod'
import { ok } from './layout-harness.ts'

/** The rows and the runs a table page reads, for the sweep states that open one. */
export function tableReplies(api: string, at: string) {
  return {
    [`POST ${api}/data/read`]: ok(readCompanyData, {
      kind: 'ROWS',
      columns: [{ name: 'pagamento', type: 'varchar' }],
      rows: [['pix']],
      more: false,
      copiedAt: at,
    }),
    [`GET ${api}/lake-layers/silver/tables/sankhya__notas/runs`]: ok(listTreatedTableRuns, []),
    [`GET ${api}/lake-layers/gold/tables/venda/runs`]: ok(listTreatedTableRuns, []),
  }
}

export function notices(at: string) {
  return {
    notifications: [
      {
        id: '77777777-7777-4777-8777-777777777777',
        createdAt: at,
        read: false,
        kind: 'TREATMENT_HELD',
        table: { layer: 'gold', name: 'venda' },
      },
      {
        id: '88888888-8888-4888-8888-888888888888',
        createdAt: at,
        read: true,
        kind: 'TREATMENT_BACK',
        table: {
          layer: 'silver',
          name: 'sankhya__notas',
          label: { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' },
        },
      },
    ],
    unread: 1,
    next: { kind: 'END' },
  } satisfies z.input<(typeof listNotifications)['success']['body']>
}
