import type { Role } from '@conexus/hub-api'
import {
  describeCompanyData,
  getAccountKinds,
  getClient,
  getClientLake,
  getCompany,
  getInvitation,
  getProject,
  getStatus,
  listClients,
  listCompanies,
  listCompanyAppAccess,
  listCompanyApps,
  listInvitations,
  listMembers,
  listModelAccounts,
  listMyApps,
  listNotifications,
  listProjects,
} from '@conexus/hub-api'
import type { Replies } from './layout-harness.ts'
import { ok, sessionReply } from './layout-harness.ts'
import { ANA, COMPANY, FUTURE, PAST } from './src/platform/fixtures.ts'
import { mayOf } from './src/platform/test-may.ts'
import { dataTreeReplies } from './sweep-data-tree-replies.ts'
import { modelAccountsPage } from './sweep-model-accounts.ts'
import { projectPreloadsPage } from './sweep-project-preloads.ts'
import { settingsLists } from './sweep-settings-lists.ts'

export const INVITATION = 'i'.repeat(32)
export const LONG_EMAIL =
  'pessoa.com.um.nome.muito.comprido.mesmo@empresa-de-nome-longo.example.test'
export const LONG_NAME =
  'Empresa de Nome Muito Comprido que Não Cabe em Uma Linha de Telefone Pequeno'
const LIVE_INVITATION = {
  id: 'p'.repeat(32),
  email: LONG_EMAIL,
  role: 'admin',
  expiresAt: '2026-10-17T12:00:00.000Z',
  revision: 0,
  state: 'PENDING',
} as const
export const INVITE_MEMBER = 'POST /api/auth/organization/invite-member'
const LIST_INVITATIONS = 'GET /api/auth/organization/list-invitations'

/** The library's own list of open invitations: a row is past its date or not. */
function invitationRows(rows: { id: string; email: string; role: string; expired?: boolean }[]) {
  return {
    status: 200,
    json: rows.map(({ expired, ...row }) => ({
      ...{ ...row, status: 'pending' },
      expiresAt: expired === true ? PAST : FUTURE,
    })),
  }
}
export const SIGNED_OUT: Replies = {
  'GET /api/auth/get-session': sessionReply(undefined),
}
export const SIGNED_IN: Replies = {
  'GET /api/auth/get-session': sessionReply(ANA),
  'GET /api/status': ok(getStatus, {
    ...{ version: 'v0.3.0', lastStart: { state: 'NONE' as const } },
    previousStart: { state: 'NONE' },
  }),
  // The router preloads Início on focus (defaultPreload: 'intent').
  'GET /api/companies': ok(listCompanies, {
    ...{ companies: [], mayOperate: false },
    next: { kind: 'END' },
  }),
  // "Seus apps" for a person in no company reads their apps.
  'GET /api/apps': ok(listMyApps, { apps: [] }),
}

/** The roles that manage the company's model accounts and connections: the owner and the administrators. */
const MANAGES: ReadonlySet<Role> = new Set(['owner', 'admin'])

export function companies(list: { name: string; role: Role }[], mayOperate: boolean) {
  const body = {
    companies: list.map(({ name, role }, index) => ({
      company: { id: String(index).repeat(32), name },
      role,
    })),
    mayOperate,
    next: { kind: 'END' },
  } as const
  const preloaded = body.companies.map(({ company, role }) =>
    companyPage(
      role,
      MANAGES.has(role) ? ['admin', 'developer', 'member'] : [],
      company.id,
      company.name,
    ),
  )
  return {
    ...Object.assign({}, ...preloaded),
    ...SIGNED_IN,
    'GET /api/companies': ok(listCompanies, body),
  }
}

function companyPage(role: Role, mayInviteAs: Role[], id = COMPANY.id, name = LONG_NAME) {
  const company = { id, name, nickname: 'empresa-teste', appsDomain: 'apps.example.test' }
  const people = [
    {
      personId: ANA.id,
      name: ANA.name,
      email: ANA.email,
      role: 'owner',
      mayRemove: false,
      mayChangeTo: [],
      ...{ jobTitle: null, department: null, mayEditProfile: false },
      invitationsSent: 0,
    },
    {
      personId: 'person-long',
      name: 'Nome Completo Muito Comprido',
      email: LONG_EMAIL,
      role: 'member',
      mayRemove: true,
      mayChangeTo: ['admin', 'developer'],
      ...{ jobTitle: null, department: null, mayEditProfile: true },
      invitationsSent: 1,
    },
  ] as const
  // The rail's Apps link preloads its page on focus, so every company page has its Projects too.
  return {
    ...SIGNED_IN,
    ...projectsPage(id),
    ...modelAccountsPage(id, MANAGES.has(role)),
    ...settingsLists(id, MANAGES.has(role)),
    // The frame's bell reads the person's notifications on every page.
    [`GET /api/companies/${id}/notifications`]: ok(listNotifications, {
      notifications: [],
      unread: 0,
      next: { kind: 'END' },
    }),
    [`GET /api/companies/${id}`]: ok(getCompany, { company, role, mayInviteAs, may: mayOf(role) }),
    [`GET /api/companies/${id}/members`]: ok(listMembers, {
      members: people.map((one) => ({ ...one, mayChangeTo: [...one.mayChangeTo] })),
      next: { kind: 'END' },
    }),
    [LIST_INVITATIONS]: invitationRows([LIVE_INVITATION]),
    // The Central, which is no member, reads a company's invitations through the Hub's own route.
    [`GET /api/companies/${id}/invitations`]: ok(listInvitations, {
      invitations: [LIVE_INVITATION],
      next: { kind: 'END' },
    }),
    // Início of who does not build reads the apps whose list holds the person.
    [`GET /api/companies/${id}/apps`]: ok(listCompanyApps, { apps: [] }),
    [`GET /api/companies/${id}/app-access`]: ok(listCompanyAppAccess, {
      people: [
        {
          personId: 'person-dora',
          name: 'Dora Pinto',
          email: LONG_EMAIL,
          apps: [
            {
              projectId: PROJECT.id,
              projectName: PROJECT.name,
              projectAddressName: PROJECT.addressName,
              role: 'gerente',
              roleLabel: 'Gerente',
            },
          ],
        },
      ],
      next: { kind: 'END' },
    }),
  }
}

/** A person with a model to start on, for whom Início opens its box. */
export function startsOn(id: string): Replies {
  return {
    [`GET /api/companies/${id}/model-accounts`]: ok(listModelAccounts, {
      company: [],
      mine: [],
      order: [],
      kinds: [],
      defaults: {
        company: null,
        mine: null,
        start: {
          model: 'anthropic/claude-sonnet-4',
          effort: 'off',
          from: 'company',
          account: 'Claude',
        },
        companyStart: null,
      },
      choices: { mine: [], company: [] },
      fallback: { enabled: false, chain: [], revision: 0 },
      usableProviders: ['anthropic'],
      mayManage: false,
    }),
  }
}

const ADDRESS = 'projeto-com-um-nome-muito-comprido--empresa-teste.apps.example.test'
const PROJECT = {
  id: 'r'.repeat(32),
  name: `Projeto com um nome muito comprido que não cabe em uma linha de telefone pequeno`,
  addressName: 'projeto-com-um-nome-muito-comprido',
  createdAt: '2026-10-17T12:00:00.000Z',
  appVersion: null,
  publishedVersion: null,
} as const

/**
 * A company's Projects, as a person of `mayDelete` sees them; no Project, no database yet, when
 * `empty`.
 */
export function projectsPage(
  id: string,
  view: {
    empty?: boolean
    mayDelete?: boolean
    appVersion?: number
    publishedVersion?: number
  } = {},
): Replies {
  return {
    [`GET /api/companies/${id}/projects`]: ok(listProjects, {
      projects: view.empty ? [] : [PROJECT],
      next: { kind: 'END' },
      databaseReady: !view.empty,
    }),
    [`GET /api/companies/${id}/projects/${PROJECT.id}`]: ok(getProject, {
      project: {
        ...PROJECT,
        ...{ mayDelete: view.mayDelete ?? true, mayPublish: view.mayDelete ?? true },
        address: ADDRESS,
        previewAddress: ADDRESS.replace('.', '--previa.'),
        appVersion: view.appVersion ?? null,
        publishedVersion: view.publishedVersion ?? null,
      },
    }),
    ...dataTreeReplies(id),
    // A table page of Dados asks the catalog for its Explorar; here the person reads no lake table.
    [`GET /api/companies/${id}/data/catalog`]: ok(describeCompanyData, {
      kind: 'CATALOG',
      systems: [],
      tables: [],
      dialect: 'TRINO',
    }),
    ...projectPreloadsPage(id, PROJECT.id),
  }
}

export const PROJECT_ID = PROJECT.id
export const PROJECT_NAME = PROJECT.name
export const PROJECT_ADDRESS_NAME = PROJECT.addressName

export const INVITATION_DETAILS = {
  company: { id: COMPANY.id, name: LONG_NAME },
  role: 'admin',
  inviterName: 'Ana Lima',
  firstOwner: false,
  revision: 0,
  expiresAt: LIVE_INVITATION.expiresAt,
} as const

export function received(state: 'PENDING' | 'EXPIRED' | 'ACCEPTED' | 'CANCELED'): Replies {
  const views = {
    PENDING: { kind: 'INVITED', ...INVITATION_DETAILS },
    ACCEPTED: { kind: 'JOINED', company: INVITATION_DETAILS.company },
    EXPIRED: { kind: 'CLOSED', state: 'EXPIRED' },
    CANCELED: { kind: 'CLOSED', state: 'CANCELED' },
  } as const
  return {
    ...SIGNED_IN,
    ...(state === 'ACCEPTED' ? companyPage('admin', ['admin', 'developer', 'member']) : {}),
    [`GET /api/invitations/${INVITATION}`]: ok(getInvitation, { invitation: views[state] }),
  }
}

export const OWNER = companyPage('owner', ['owner', 'admin', 'developer', 'member'])
export const DEVELOPER = companyPage('developer', [])
export const MEMBER = companyPage('member', [])
export const WITH_EXPIRED: Replies = {
  ...OWNER,
  [LIST_INVITATIONS]: invitationRows([
    LIVE_INVITATION,
    { id: 'e'.repeat(32), email: `vencido.${LONG_EMAIL}`, role: 'member', expired: true },
  ]),
}
export const NO_COMPANIES = companies([], false)

export const CLIENT_ID = 'k'.repeat(32)
const CLIENT = {
  companyId: CLIENT_ID,
  cnpj: '12ABC34501DE35',
  legalName: `${LONG_NAME} Comércio e Serviços Ltda`,
  name: LONG_NAME,
  registeredAt: '2026-10-16T12:00:00.000Z',
  revision: 0,
  state: {
    kind: 'AWAITING_OWNER',
    ownerInvitation: { ...LIVE_INVITATION, state: 'EXPIRED' },
  },
} as const
const ACTIVE = {
  ...CLIENT,
  state: {
    kind: 'ACTIVE' as const,
    activeSince: '2026-10-17T12:00:00.000Z',
    owners: [{ name: 'Nome Completo Muito Comprido', email: LONG_EMAIL }],
  },
}

const DELETING = { ...CLIENT, state: { kind: 'DELETING' as const } }

/** The Operations Central as the operator sees it, with `client` behind its one row. */
export function central(client: 'AWAITING' | 'ACTIVE' | 'DELETING' | 'NONE'): Replies {
  const shown = { ACTIVE, DELETING, AWAITING: CLIENT, NONE: CLIENT }[client]
  const listed = client === 'NONE' ? [] : [shown]
  return {
    ...(client === 'ACTIVE' ? companyPage('owner', ['owner'], CLIENT_ID) : {}),
    ...companies([], true),
    'GET /api/clients': ok(listClients, {
      clients: listed,
      total: listed.length,
      next: { kind: 'END' },
    }),
    [`GET /api/clients/${CLIENT_ID}`]: ok(getClient, { client: shown }),
    [`GET /api/clients/${CLIENT_ID}/account-kinds`]: ok(getAccountKinds, { kinds: [] }),
    [`GET /api/clients/${CLIENT_ID}/lake`]: ok(getClientLake, { lake: { state: 'NONE' } }),
  }
}
