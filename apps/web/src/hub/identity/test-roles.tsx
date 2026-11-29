import {
  getCompany,
  listConnections,
  listInvitations,
  listMembers,
  listProjects,
  RoleView,
} from '@conexus/hub-api'
import { createMemoryHistory } from '@tanstack/react-router'
import { render } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { Conexus, createConexus } from '../../main.tsx'
import { ANA, COMPANY } from '../../platform/fixtures.ts'
import { libraryInvitations, memberView, sessionRead } from '../../platform/test-hub.tsx'
import { companyAppAccessRead } from '../../platform/test-hub-access.tsx'
import { KIT_SANKHYA as SANKHYA } from '../../platform/test-kit.ts'
import { mayOf } from '../../platform/test-may.ts'
import { server } from './test-people.tsx'

export { server } from './test-people.tsx'

const EVERY = SANKHYA.subjects.flatMap((subject) => subject.operations)
const READS = EVERY.filter((operation) => operation.effect === 'READ')

function viewOf(
  role: string,
  label: string,
  kind: RoleView['kind'],
  ops: readonly string[],
  members = 0,
) {
  return RoleView.parse({
    ...{ role, label, kind, connectors: { sankhya: ops }, members },
    unattended: kind === 'ALL',
  })
}

/** The four roles every company has, as a company that created none sees them. */
export const FIXED = [
  viewOf(
    'owner',
    'Dono',
    'ALL',
    EVERY.map((one) => one.id),
    1,
  ),
  viewOf(
    'admin',
    'Administrador',
    'ALL',
    EVERY.map((one) => one.id),
  ),
  viewOf(
    'developer',
    'Desenvolvedor',
    'EDITABLE',
    READS.map((one) => one.id),
  ),
  viewOf(
    'member',
    'Membro',
    'EDITABLE',
    READS.map((one) => one.id),
    1,
  ),
]

export const ATENDENTE = viewOf('atendente', 'Atendente', 'CUSTOM', ['pedidos'], 1)

export function customRole(label: string, role: string, ops: readonly string[], members = 0) {
  return viewOf(role, label, 'CUSTOM', ops, members)
}

type View = {
  /** The viewer's role in the company. */
  as: 'owner' | 'admin' | 'developer' | 'member'
  roles?: RoleView[]
  people?: Parameters<typeof memberView>[0][]
  mayInviteAs?: string[]
  /** The open invitations, one list for each page the Hub answers. */
  invitationPages?: { email: string; role: string }[][]
}

type Written = { method: string; path: string; body?: unknown }[]

/** The library's role and member endpoints over the roles a test holds; each write is recorded. */
function libraryRoleHandlers(roles: RoleView[], written: Written) {
  return [
    http.get('*/api/auth/organization/list-roles', () =>
      HttpResponse.json(
        roles
          .filter((one) => one.kind !== 'ALL')
          .map((one) => ({
            role: one.role,
            label: one.label,
            permission: {
              connector_sankhya: Object.values(one.connectors).flat(),
              ...(one.unattended ? { agent: ['publishUnattendedWrite'] } : {}),
            },
          })),
      ),
    ),
    http.get('*/api/auth/organization/list-members', ({ request }) => {
      const asked = new URL(request.url).searchParams
      if (asked.get('filterField') === 'userId') {
        return HttpResponse.json({
          members: [{ id: `member-of-${asked.get('filterValue')}`, role: 'member' }],
          total: 1,
        })
      }
      const people = roles.flatMap((one) =>
        Array.from({ length: one.members }, (_, index) => ({
          id: `${one.role}-${index}`,
          role: one.role,
        })),
      )
      return HttpResponse.json({ members: people, total: people.length })
    }),
    http.post('*/api/auth/organization/update-role', async ({ request }) => {
      const body = await request.json()
      written.push({ method: 'POST', path: 'update-role', body })
      return HttpResponse.json({ success: true })
    }),
    http.post('*/api/auth/organization/create-role', async ({ request }) => {
      const body = await request.json()
      written.push({ method: 'POST', path: 'create-role', body })
      return HttpResponse.json({ success: true })
    }),
    http.post('*/api/auth/organization/delete-role', async ({ request }) => {
      written.push({ method: 'POST', path: 'delete-role', body: await request.json() })
      return HttpResponse.json({ success: true })
    }),
  ]
}

/** The Hub's own page of open invitations, one list for each page it answers. */
function invitationsRead(pages: { email: string; role: string }[][]) {
  return http.get(`*/api/companies/${COMPANY.id}/invitations`, ({ request }) => {
    const at = Number(new URL(request.url).searchParams.get('page') ?? 0)
    return HttpResponse.json(
      listInvitations.success.body.parse({
        invitations: (pages[at] ?? []).map((one, index) => ({
          id: `${at}${index}`.padEnd(32, 'i'),
          expiresAt: '2026-10-17T12:00:00.000Z',
          revision: 0,
          state: 'PENDING',
          ...one,
        })),
        next: at + 1 < pages.length ? { kind: 'MORE', page: String(at + 1) } : { kind: 'END' },
      }),
    )
  })
}

/** The Hub as one person sees it; the roles written are kept, and each write recorded. */
export function hub(view: View) {
  const roles = [...(view.roles ?? FIXED)]
  const written: Written = []
  server.use(
    sessionRead(() => ANA),
    companyAppAccessRead(undefined, view.as !== 'member'),
    http.get(`*/api/companies/${COMPANY.id}`, () =>
      HttpResponse.json(
        getCompany.success.body.parse({
          company: COMPANY,
          role: view.as,
          mayInviteAs:
            view.mayInviteAs ??
            (view.as === 'owner' || view.as === 'admin' ? ['admin', 'member'] : []),
          may: mayOf(view.as),
        }),
      ),
    ),
    http.get(`*/api/companies/${COMPANY.id}/members`, () =>
      HttpResponse.json(
        listMembers.success.body.parse({
          members: (view.people ?? []).map((one) => memberView(one)),
          next: { kind: 'END' },
        }),
      ),
    ),
    libraryInvitations(() =>
      (view.invitationPages ?? []).flat().map((one, index) => ({
        id: `${index}`.padEnd(32, 'i'),
        state: 'PENDING' as const,
        ...one,
      })),
    ),
    invitationsRead(view.invitationPages ?? [[]]),
    http.get(`*/api/companies/${COMPANY.id}/projects`, () =>
      HttpResponse.json(
        listProjects.success.body.parse({
          projects: [],
          next: { kind: 'END' },
          databaseReady: true,
        }),
      ),
    ),
    http.get(`*/api/companies/${COMPANY.id}/connections`, () =>
      HttpResponse.json(
        listConnections.success.body.parse({
          connectors: [SANKHYA],
          connections: [],
          mayManage: true,
        }),
      ),
    ),
    ...libraryRoleHandlers(roles, written),
  )
  return { roles, written, server }
}

export function open(path = '/settings/roles') {
  const conexus = createConexus(
    createMemoryHistory({ initialEntries: [`/companies/${COMPANY.id}${path}`] }),
  )
  return { ...render(<Conexus conexus={conexus} />), router: conexus.router }
}
