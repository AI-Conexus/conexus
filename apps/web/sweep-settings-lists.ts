import {
  LAKE_LAYERS,
  listDataGrants,
  listDataReads,
  listLakeFolders,
  listLakeTables,
  listTeams,
  listTreatedTables,
} from '@conexus/contracts'
import type { Replies } from './layout-harness.ts'
import { ok } from './layout-harness.ts'
import { connectionsPage } from './sweep-connections.ts'
import { networkPage } from './sweep-network.ts'

/** The Registro de dados, which only whoever manages the company reads: empty. */
function dataReadsPage(id: string, mayManage: boolean): Replies {
  const empty = ok(listDataReads, { reads: [], next: { kind: 'END' } })
  return mayManage ? { [`GET /api/companies/${id}/data-reads`]: empty } : {}
}

/** What Acesso reads that no other list here gives, for whoever manages the company: nothing granted, no table, no folder. */
function accessPage(id: string, mayManage: boolean): Replies {
  const path = `/api/companies/${id}`
  return mayManage
    ? {
        [`GET ${path}/data-grants`]: ok(listDataGrants, { targets: [], apps: [] }),
        [`GET ${path}/lake-tables`]: ok(listLakeTables, []),
        [`GET ${path}/data/treated`]: ok(listTreatedTables, {
          lake: 'CURRENT',
          lastRun: null,
          tables: [],
        }),
        ...Object.fromEntries(
          LAKE_LAYERS.map((layer) => [
            `GET ${path}/lake-layers/${layer}/folders`,
            ok(listLakeFolders, []),
          ]),
        ),
      }
    : {}
}

/** The company's groups, which every member reads: one with a long name and one with nobody. */
function teamsPage(id: string): Replies {
  const teams = [
    {
      id: 'g'.repeat(32),
      name: 'Atendimento das lojas do interior e do litoral',
      members: [{ personId: 'person-davi', name: 'Davi Costa' }],
    },
    { id: 'h'.repeat(32), name: 'Vendas', members: [] },
  ]
  return { [`GET /api/companies/${id}/teams`]: ok(listTeams, { teams }) }
}

/**
 * What the company's settings read: the connections, the groups, Acesso and the Registro they preload
 * on focus, each from its own page's replies.
 */
export function settingsLists(id: string, mayManage: boolean): Replies {
  return {
    ...accessPage(id, mayManage),
    ...connectionsPage(id, mayManage),
    ...dataReadsPage(id, mayManage),
    ...networkPage(id),
    ...teamsPage(id),
  }
}
