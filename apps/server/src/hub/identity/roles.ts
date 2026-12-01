import type { Role } from '@conexus/hub-api'
import { createAccessControl } from 'better-auth/plugins/access'
import {
  adminAc,
  defaultStatements,
  memberAc,
  ownerAc,
} from 'better-auth/plugins/organization/access'

const MANAGE_COMPANY = {
  project: ['create', 'delete'],
  modelAccount: ['manage'],
  appAccess: ['manage'],
  connection: ['manage'],
  request: ['create', 'decide'],
  companyMemory: ['manage'],
  dataRead: ['read'],
  network: ['manage'],
  treatment: ['propose', 'approve'],
} as const

// Every member asks to publish a version; only an owner or an administrator decides (step 24.3.4, "3").
const ASK = { request: ['create'] } as const

// Only an owner or an administrator publishes a write that runs without asking (step 24.5).
const UNATTENDED = ['publishUnattendedWrite'] as const

// Who uses every connector's operation by their role: an owner or an administrator. Any other role
// uses only what the company's grants of data give it (step C, U3).
const CONNECTORS = { connector: ['use'] } as const

// What makes a person a builder: they publish apps, manage and publish agents, create automations
// and ask the Assistant (step 24.3.4, U1). The connections stay the administrators', and so do the
// company's copies (founder, 2026-11-16: out of the role, nobody sees; a developer sees data as a member).
const BUILD = {
  app: ['publish', 'viewData'],
  agent: ['manage', 'publish'],
  automation: ['manage'],
  assistant: ['ask'],
  network: ['open'],
} as const

/**
 * The statements the organization plugin's roles may hold: its own and the Hub's. The four roles
 * below are its defaults and what each does to a Project (founder, step 7, P1 A). Every member
 * creates one; only an owner or an administrator deletes one and changes its model accounts (step
 * 11, D4), gives and takes a person's access to an app (step 18, B), and links, tests and removes
 * the company's connections (step 19, D), and writes the company's memory and instructions
 * (alignment of the Assistant, U9), and reads the Registro de dados (founder, 2026-11-21, D1 (a)),
 * and opens and closes the domains of the company's internet list; a developer opens a domain for a
 * conversation only, and only the owner turns the whole internet on or off (the network step). Only
 * the owner chooses the company's nickname (step 8, N1). The plugin's routes and the Hub's
 * admission read this one table, so who may do what lives here alone (code C26).
 */
export const ac = createAccessControl({
  ...defaultStatements,
  project: ['create', 'delete'],
  company: ['nickname'],
  modelAccount: ['manage'],
  appAccess: ['manage'],
  connection: ['manage'],
  connector: ['use'],
  app: ['publish', 'viewData'],
  agent: ['manage', 'publish', ...UNATTENDED],
  automation: ['manage'],
  assistant: ['ask'],
  copy: ['manage'],
  request: ['create', 'decide'],
  companyMemory: ['manage'],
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
    copy: ['manage'],
    agent: [...BUILD.agent, ...UNATTENDED],
    network: [...BUILD.network, 'manage', 'openAll'],
    company: ['nickname'],
    audit: ['read'],
  }),
  admin: ac.newRole({
    ...adminAc.statements,
    ...MANAGE_COMPANY,
    ...BUILD,
    ...CONNECTORS,
    copy: ['manage'],
    agent: [...BUILD.agent, ...UNATTENDED],
    network: [...BUILD.network, 'manage'],
  }),
  developer: ac.newRole({
    ...memberAc.statements,
    project: ['create'],
    ...BUILD,
    ...ASK,
  }),
  member: ac.newRole({
    ...memberAc.statements,
    project: ['create'],
    assistant: ['ask'],
    ...ASK,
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
