import type { FailureCode, Member as MemberRow } from '@conexus/hub-api'
import {
  Client,
  FAILURES,
  getCompany,
  getProject,
  listCompanies,
  listInvitations,
  listMembers,
  listModelAccounts,
  listProjects,
  Member,
  PROBLEM_MEDIA_TYPE,
  ProjectSummary,
} from '@conexus/hub-api'
import { HttpResponse, http } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll } from 'vitest'
import type { LibraryRow } from './fixtures.ts'
import { ANA, COMPANY, FUTURE, PAST, problemOf } from './fixtures.ts'
import { readsByName } from './test-hub-names.tsx'
import { mayOf } from './test-may.ts'

export const NO_COMPANIES = listCompanies.success.body.parse({
  companies: [],
  mayOperate: false,
  next: { kind: 'END' },
})
const STATUS = {
  version: 'v0.1.0',
  lastStart: { state: 'NONE' },
  previousStart: { state: 'NONE' },
} as const

const AUTH = '*/api/auth'

/** The library's session read: its session and user for the person `signedIn` returns, or null for nobody. */
export function sessionRead(signedIn: () => typeof ANA | undefined) {
  return http.get(`${AUTH}/get-session`, () => {
    const person = signedIn()
    return HttpResponse.json(
      person
        ? {
            session: { id: 'session-1', userId: person.id, token: 'token-1' },
            user: { ...person, emailVerified: true },
          }
        : null,
    )
  })
}

/** What the library answers a refusal with: its `code` and `message`, and a status. */
export function authRefusal(code: string | undefined, status: number) {
  return HttpResponse.json({ code, message: 'refused' }, { status })
}

type MemberFields = {
  personId: string
  name: string
  email: string
  role: string
  mayChangeTo?: string[]
} & Partial<
  Pick<MemberRow, 'mayRemove' | 'invitationsSent' | 'jobTitle' | 'department' | 'mayEditProfile'>
>

/** A person of a company as the Hub lists them: nothing to do to them unless the test says so. */
export function memberView(person: MemberFields) {
  return Member.parse({
    ...{ mayRemove: false, mayChangeTo: [], invitationsSent: 0 },
    ...{ jobTitle: null, department: null, mayEditProfile: false },
    ...person,
  })
}

/** The company page's reads: the company as `role` sees it, and its members. */
export function companyRead(view: {
  role: string
  mayInviteAs?: string[]
  members?: MemberFields[]
  nickname?: string | null
}) {
  return [
    http.get(`*/api/companies/${COMPANY.id}`, () =>
      HttpResponse.json(
        getCompany.success.body.parse({
          company: {
            ...COMPANY,
            nickname: view.nickname === undefined ? COMPANY.nickname : view.nickname,
          },
          role: view.role,
          mayInviteAs: view.mayInviteAs ?? [],
          may: mayOf(view.role),
        }),
      ),
    ),
    http.get(`*/api/companies/${COMPANY.id}/members`, () =>
      HttpResponse.json(
        listMembers.success.body.parse({ members: view.members ?? [], next: { kind: 'END' } }),
      ),
    ),
  ]
}

/**
 * The Hub a person lands on after signing in as Ana: the session (signing in sets `state`), the
 * status and the company list, which `onCompaniesRead` sees with its query string.
 */
export function homeHub(
  state: { signedIn: boolean },
  companies: unknown = NO_COMPANIES,
  onCompaniesRead: (search: string) => void = () => undefined,
) {
  return [
    sessionRead(() => (state.signedIn ? ANA : undefined)),
    http.post(`${AUTH}/sign-in/email`, () => {
      state.signedIn = true
      return HttpResponse.json({ redirect: false, token: 'token-1', user: ANA })
    }),
    http.get('*/api/status', () => HttpResponse.json(STATUS)),
    http.get('*/api/companies', ({ request }) => {
      onCompaniesRead(new URL(request.url).search)
      return HttpResponse.json(listCompanies.success.body.parse(companies))
    }),
  ]
}

const COMPANY_ID = 'b'.repeat(32)

/** A client of the Central awaiting its administrator, its owner invitation in `state`. */
export function awaitingClient(state: 'PENDING' | 'EXPIRED' | 'DECLINED' | 'CANCELED' = 'PENDING') {
  return Client.parse({
    companyId: COMPANY_ID,
    cnpj: '12ABC34501DE35',
    legalName: 'Empresa Teste Ltda',
    name: 'Empresa Teste',
    registeredAt: '2026-10-16T12:00:00.000Z',
    revision: 0,
    state: {
      kind: 'AWAITING_OWNER',
      ownerInvitation: {
        id: 'c'.repeat(32),
        email: 'davi@example.test',
        state,
        expiresAt: '2026-10-18T12:00:00.000Z',
        revision: 0,
      },
    },
  })
}

export const ACTIVE_CLIENT = Client.parse({
  ...awaitingClient(),
  state: {
    kind: 'ACTIVE',
    activeSince: '2026-10-17T12:00:00.000Z',
    owners: [{ name: 'Davi Costa', email: 'davi@example.test' }],
  },
})

/** A client the Central started to delete, its company's database still in Neon. */
export const DELETING_CLIENT = Client.parse({ ...awaitingClient(), state: { kind: 'DELETING' } })

/** The Hub as the operator sees it: the Central's list and each client of it. */
export function centralHub(clients: Client[]) {
  return [
    ...homeHub({ signedIn: true }, { ...NO_COMPANIES, mayOperate: true }),
    http.get('*/api/clients', () =>
      HttpResponse.json({ clients, total: clients.length, next: { kind: 'END' } }),
    ),
    http.get('*/api/clients/:companyId', ({ params }) => {
      const client = clients.find((one) => one.companyId === params.companyId)
      return client ? HttpResponse.json({ client }) : refusal('NOT_FOUND')
    }),
    // The client page reads the account kinds the Central opens; none are open here.
    http.get('*/api/clients/:companyId/account-kinds', () => HttpResponse.json({ kinds: [] })),
    // The client page reads its data lake; none exists here.
    http.get('*/api/clients/:companyId/lake', () => HttpResponse.json({ lake: { state: 'NONE' } })),
    http.get(`*/api/companies/:companyId/members`, () =>
      HttpResponse.json(
        listMembers.success.body.parse({
          members: [
            memberView({
              personId: 'person-davi',
              name: 'Davi Costa',
              email: 'davi@example.test',
              role: 'owner',
              mayRemove: true,
              mayChangeTo: ['admin', 'member'],
            }),
          ],
          next: { kind: 'END' },
        }),
      ),
    ),
    http.get(`*/api/companies/:companyId/invitations`, () =>
      HttpResponse.json(
        listInvitations.success.body.parse({ invitations: [], next: { kind: 'END' } }),
      ),
    ),
    libraryInvitations(() => []),
  ]
}

/** The library's own `list-invitations`, as a person with the right to read it sees it (U4). */
export function libraryInvitations(rows: () => readonly LibraryRow[], onRead?: () => void) {
  return http.get('*/api/auth/organization/list-invitations', () => {
    onRead?.()
    return HttpResponse.json(
      rows().map(({ state, ...row }) => ({
        ...{ ...row, status: 'pending', organizationId: 'company', inviterId: 'person' },
        expiresAt: row.expiresAt ?? (state === 'EXPIRED' ? PAST : FUTURE),
      })),
    )
  })
}

/**
 * The Hub as a test sees it: no request goes unanswered, and each test starts with nobody signed in
 * and no company, which the account menu reads on every page of the frame.
 */
export function hubServer() {
  const server = setupServer(
    ...readsByName(() => server.listHandlers()),
    sessionRead(() => undefined),
    http.get('*/api/companies', () => HttpResponse.json(NO_COMPANIES)),
    http.get('*/api/apps', () => HttpResponse.json({ apps: [] })),
    // "Seus apps" on the Início of who does not build; none here.
    http.get('*/api/companies/:companyId/apps', () => HttpResponse.json({ apps: [] })),
    // The invitation form and the administration record read the company's groups; none here.
    http.get('*/api/companies/:companyId/teams', () => HttpResponse.json({ teams: [] })),
    http.get('*/api/companies/:companyId/app-access', () =>
      HttpResponse.json({ people: [], next: { kind: 'END' } }),
    ),
    http.get('*/api/companies/:companyId/model-accounts', () =>
      HttpResponse.json(
        listModelAccounts.success.body.parse({
          company: [],
          mine: [],
          order: [],
          kinds: [],
          defaults: { company: null, mine: null, start: null, companyStart: null },
          choices: { mine: [], company: [] },
          mayManage: false,
          fallback: { enabled: false, chain: [], revision: 0 },
          usableProviders: [],
        }),
      ),
    ),
    http.get('*/api/companies/:companyId/notifications', () =>
      HttpResponse.json({ notifications: [], unread: 0, next: { kind: 'END' } }),
    ),
    http.get('*/api/companies/:companyId/connections', () =>
      HttpResponse.json({ connectors: [], connections: [], mayManage: true }),
    ),
    // Dados' table pages ask the catalog for their Explorar; here the person reads no lake table.
    http.get('*/api/companies/:companyId/data/catalog', () =>
      HttpResponse.json({ kind: 'CATALOG', systems: [], tables: [], dialect: 'TRINO' }),
    ),
  )
  beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
  afterEach(() => server.resetHandlers())
  afterAll(() => server.close())
  return server
}

/** The Hub's refusal for a failure code, as the server sends it. */
export function refusal(code: FailureCode) {
  return HttpResponse.json(problemOf(code), {
    status: FAILURES[code].status,
    headers: { 'content-type': PROBLEM_MEDIA_TYPE },
  })
}

function edgePage(status: number) {
  return new HttpResponse('<html><body>Gateway</body></html>', {
    status,
    headers: { 'content-type': 'text/html' },
  })
}

/**
 * Replies after which the browser cannot tell whether the Hub acted: the key stays (code C37, web
 * W24). `cut` is the start of a write's success body, cut off.
 */
export function undecided(cut: string): [string, () => Response][] {
  return [
    ['resposta cortada', () => new HttpResponse(cut, { status: 201 })],
    ['502 da borda', () => edgePage(502)],
    ['504 da borda', () => edgePage(504)],
    ['banco sem resposta', () => refusal('DATABASE_UNAVAILABLE')],
  ]
}

export const PEDIDOS_ADDRESS = 'pedidos--empresa-teste.apps.example.test'
export const PEDIDOS_PREVIEW_ADDRESS = 'pedidos--empresa-teste--previa.apps.example.test'

export const PEDIDOS = ProjectSummary.parse({
  ...{ id: 'p'.repeat(32), name: 'Pedidos', addressName: 'pedidos' },
  createdAt: '2026-10-17T12:00:00.000Z',
  ...{ appVersion: null, publishedVersion: null },
})

/** What the Hub shows of Empresa Teste's Projects; a test changes it between reads. */
export type ProjectsView = {
  projects: ProjectSummary[]
  databaseReady: boolean
  mayDelete: boolean
  /** The Projects' address, `null` for those made by step 7's image; Pedidos' own by default. */
  address?: string | null
  /** The number of the app's version on the air, `null` before its first app; `null` by default. */
  appVersion?: number | null
  publishedVersion?: number | null
  role?: string
  /** Whether the viewer publishes; who deletes does by default (step 24.3.4). */
  mayPublish?: boolean
}

/** The session, the company and the Projects' two reads, which answer from `view` at each read. */
export function projectsRead(view: ProjectsView) {
  return [
    sessionRead(() => ANA),
    ...companyRead({ role: view.role ?? 'owner' }),
    http.get(`*/api/companies/${COMPANY.id}/projects`, () =>
      HttpResponse.json(
        listProjects.success.body.parse({
          projects: view.projects,
          next: { kind: 'END' },
          databaseReady: view.databaseReady,
        }),
      ),
    ),
    http.get(`*/api/companies/${COMPANY.id}/projects/:projectId`, ({ params }) => {
      const project = view.projects.find((one) => one.id === params.projectId)
      return project
        ? HttpResponse.json(
            getProject.success.body.parse({
              project: {
                ...project,
                // Who deletes here publishes too: the owner's view, or the member's (step 24.3.4).
                ...{ mayDelete: view.mayDelete, mayPublish: view.mayPublish ?? view.mayDelete },
                ...(view.address === null && { addressName: null }),
                address: view.address === undefined ? PEDIDOS_ADDRESS : view.address,
                previewAddress: view.address === null ? null : PEDIDOS_PREVIEW_ADDRESS,
                appVersion: view.appVersion ?? null,
                publishedVersion: view.publishedVersion ?? null,
              },
            }),
          )
        : refusal('NOT_FOUND')
    }),
  ]
}
