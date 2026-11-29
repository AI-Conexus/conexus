import { listDataReads } from '@conexus/hub-api'
import type { Replies } from './layout-harness.ts'
import { ok } from './layout-harness.ts'
import { KIT_SANKHYA as SANKHYA } from './src/platform/test-kit.ts'
import { connectionsPage } from './sweep-connections.ts'
import { networkPage } from './sweep-network.ts'

const EVERY = SANKHYA.subjects.flatMap((subject) => subject.operations)
const READS = EVERY.filter((operation) => operation.effect === 'READ')

function role(
  name: string,
  label: string,
  kind: 'ALL' | 'EDITABLE' | 'CUSTOM',
  ids: string[],
  members: number,
) {
  return {
    role: name,
    label,
    kind,
    connectors: { sankhya: ids },
    unattended: kind === 'ALL',
    members,
  }
}

const ROLES = [
  role(
    'owner',
    'Dono',
    'ALL',
    EVERY.map((one) => one.id),
    1,
  ),
  role(
    'admin',
    'Administrador',
    'ALL',
    EVERY.map((one) => one.id),
    0,
  ),
  role(
    'developer',
    'Desenvolvedor',
    'EDITABLE',
    READS.map((one) => one.id),
    0,
  ),
  role(
    'member',
    'Membro',
    'EDITABLE',
    READS.map((one) => one.id),
    1,
  ),
  role('atendente', 'Atendente', 'CUSTOM', ['pedidos'], 1),
  role('financeiro', 'Financeiro', 'CUSTOM', ['pedidos'], 2),
]

/** The company's roles, which only whoever manages them reads. */
function rolesPage(_id: string, mayManage: boolean): Replies {
  if (!mayManage) return {}
  // The library's own list-roles keeps a row for each role but the owner's and the administrator's.
  const rows = ROLES.filter((one) => one.kind !== 'ALL').map((one) => ({
    role: one.role,
    label: one.label,
    permission: { connector_sankhya: one.connectors.sankhya },
  }))
  const people = ROLES.flatMap((one) =>
    Array.from({ length: one.members }, (_, index) => ({
      id: `${one.role}-${index}`,
      role: one.role,
    })),
  )
  return {
    'GET /api/auth/organization/list-roles': { status: 200, json: rows },
    'GET /api/auth/organization/list-members': {
      status: 200,
      json: { members: people, total: people.length },
    },
  }
}

/** The Registro de dados, which only whoever manages the company reads: empty. */
function dataReadsPage(id: string, mayManage: boolean): Replies {
  const empty = ok(listDataReads, { reads: [], next: { kind: 'END' } })
  return mayManage ? { [`GET /api/companies/${id}/data-reads`]: empty } : {}
}

/**
 * What the company's settings read: the connections, the roles and the Registro they preload on focus,
 * each from its own page's replies.
 */
export function settingsLists(id: string, mayManage: boolean): Replies {
  return {
    ...connectionsPage(id, mayManage),
    ...rolesPage(id, mayManage),
    ...dataReadsPage(id, mayManage),
    ...networkPage(id),
  }
}
