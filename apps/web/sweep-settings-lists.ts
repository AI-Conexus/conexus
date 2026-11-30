import { listDataReads } from '@conexus/hub-api'
import type { Replies } from './layout-harness.ts'
import { ok } from './layout-harness.ts'
import { connectionsPage } from './sweep-connections.ts'
import { networkPage } from './sweep-network.ts'

/** The Registro de dados, which only whoever manages the company reads: empty. */
function dataReadsPage(id: string, mayManage: boolean): Replies {
  const empty = ok(listDataReads, { reads: [], next: { kind: 'END' } })
  return mayManage ? { [`GET /api/companies/${id}/data-reads`]: empty } : {}
}

/**
 * What the company's settings read: the connections and the Registro they preload on focus,
 * each from its own page's replies.
 */
export function settingsLists(id: string, mayManage: boolean): Replies {
  return {
    ...connectionsPage(id, mayManage),
    ...dataReadsPage(id, mayManage),
    ...networkPage(id),
  }
}
