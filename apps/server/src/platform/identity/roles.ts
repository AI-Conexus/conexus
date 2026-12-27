import type { Role } from '@conexus/contracts'
import { createAccessControl } from 'better-auth/plugins/access'
import {
  adminAc,
  defaultStatements,
  memberAc,
  ownerAc,
} from 'better-auth/plugins/organization/access'

const MANAGE_COMPANY = {
  project: ['create', 'delete', 'read', 'readAll'],
  modelAccount: ['manage'],
  appAccess: ['manage'],
  connection: ['manage'],
  dataRead: ['read'],
  network: ['manage'],
  treatment: ['propose', 'approve'],
} as const

// Who uses every connector's operation by their role: an owner or an administrator. Any other role
// uses only what the company's grants of data give it (step C, U3).
const CONNECTORS = { connector: ['use'] } as const

// What makes a person a builder: they create Projetos and enter the ones they are in, publish apps
// and ask the Assistant (step 24.3.4, U1; part 2 of access). The connections stay the
// administrators', and so do the company's copies (founder, 2026-11-16: out of the role, nobody
// sees; a developer sees data as a member).
const BUILD = {
  project: ['create', 'read'],
  app: ['publish', 'viewData'],
  assistant: ['ask'],
  network: ['open'],
} as const

/**
 * The statements the organization plugin's roles may hold: its own and the Hub's. The four roles
 * below are its defaults and what each does to a Projeto. An owner or an administrator reads every
 * one (`readAll`); a developer creates one and enters the ones they created or were given (`read`,
 * with a row in `projects.project_member`); a member enters none (founder, 2026-12-01 ~10h15). Only
 * an owner or an administrator deletes one and changes its model accounts (step 11, D4), gives
 * and takes a person's access to an app (step 18, B), links, tests and removes the company's
 * connections (step 19, D), reads the Registro de dados (founder, 2026-11-21, D1 (a)), and opens
 * and closes the domains of the company's internet list; a developer opens a domain for a
 * conversation only, and only the owner turns the whole internet on or off (the network step). Only
 * the owner chooses the company's nickname (step 8, N1). The plugin's routes and the Hub's
 * admission read this one table, so who may do what lives here alone (code C26).
 */
export const ac = createAccessControl({
  ...defaultStatements,
  project: ['create', 'delete', 'read', 'readAll'],
  company: ['nickname'],
  modelAccount: ['manage'],
  appAccess: ['manage'],
  connection: ['manage'],
  connector: ['use'],
  app: ['publish', 'viewData'],
  assistant: ['ask'],
  copy: ['manage'],
  dataRead: ['read'],
  audit: ['read'],
  network: ['manage', 'open', 'openAll'],
  treatment: ['propose', 'approve'],
})

export const ROLES = {
  owner: ac.newRole({
    ...ownerAc.statements,
    ...MANAGE_COMPANY,
    ...BUILD,
    ...CONNECTORS,
    project: MANAGE_COMPANY.project,
    copy: ['manage'],
    network: [...BUILD.network, 'manage', 'openAll'],
    company: ['nickname'],
    audit: ['read'],
  }),
  admin: ac.newRole({
    ...adminAc.statements,
    ...MANAGE_COMPANY,
    ...BUILD,
    ...CONNECTORS,
    project: MANAGE_COMPANY.project,
    copy: ['manage'],
    network: [...BUILD.network, 'manage'],
  }),
  developer: ac.newRole({
    ...memberAc.statements,
    ...BUILD,
  }),
  member: ac.newRole({
    ...memberAc.statements,
    assistant: ['ask'],
  }),
}

/** What is asked of a role: each resource with its actions. */
export type Asked = {
  readonly [Resource in keyof typeof ac.statements]?: readonly (typeof ac.statements)[Resource][number][]
}

/**
 * Whether the role holds the statement: the access plugin's own `authorize`, over the table the
 * organization plugin's `hasPermission` reads for its routes.
 */
export function roleAllows(role: Role, asked: Asked): boolean {
  const request = Object.fromEntries(
    Object.entries(asked).map(([resource, actions]) => [resource, [...actions]]),
  )
  return ROLES[role].authorize(request).success
}
