import { z } from 'zod'
import { ProjectId } from '../core/library-ids.ts'
import { defineOperation } from '../core/operation.ts'
import { ProjectAddressName } from '../identity/address.ts'
import { CompanyId, Next, Page } from '../identity/companies.ts'
import { Email, PersonId } from '../identity/identity.ts'

/** The longest Project name, in characters, the same as a company's. */
export const PROJECT_NAME_MAX_LENGTH = 100
/** Trimmed and in normal form C, so "Ação" typed two ways is one name. */
export const ProjectName = z
  .string()
  .trim()
  .normalize('NFC')
  .min(1)
  .max(PROJECT_NAME_MAX_LENGTH)
  .brand('ProjectName')
export type ProjectName = z.infer<typeof ProjectName>

/** The text a person searches in Project names: trimmed, in normal form C, no longer than a name. */
const ProjectSearch = z.string().trim().normalize('NFC').min(1).max(PROJECT_NAME_MAX_LENGTH)

export const ProjectSummary = z.object({
  id: ProjectId,
  name: z.string().min(1),
  createdAt: z.iso.datetime(),
  /** The number of the version in the Prévia; null before its first. */
  appVersion: z.int().positive().nullable(),
  /** The number of the published version; null before the first Publicar. */
  publishedVersion: z.int().positive().nullable(),
  /** The Projeto's name in its company's addresses, `pedidos`; null for one made with no app address. */
  addressName: ProjectAddressName.nullable(),
})
export type ProjectSummary = z.infer<typeof ProjectSummary>

/**
 * `mayDelete` and `mayPublish` are what the viewer's role allows, the Hub's one answer (code C26).
 * `address` is the app's host name, `null` for a Projeto made while the Hub ran step 7's image; `previewAddress` is the Prévia's,
 * `null` also when the label leaves no room for the mark.
 */
export const Project = ProjectSummary.extend({
  mayDelete: z.boolean(),
  mayPublish: z.boolean(),
  address: z.string().min(1).nullable(),
  previewAddress: z.string().min(1).nullable(),
})
export type Project = z.infer<typeof Project>

const InCompany = z.object({ companyId: CompanyId })
const OfProject = InCompany.extend({ projectId: ProjectId })
const Named = z.object({ name: ProjectName })

export const listProjects = defineOperation({
  id: 'listProjects',
  summary:
    'Lists the Projects of a company the person belongs to, all of them or those whose name holds a text, without case, and whether its database exists.',
  method: 'GET',
  path: '/api/companies/{companyId}/projects',
  bodyLimit: 1024,
  input: { params: InCompany, query: Page.extend({ q: ProjectSearch.optional() }) },
  success: {
    status: 200,
    body: z.object({
      projects: z.array(ProjectSummary),
      next: Next,
      databaseReady: z.boolean(),
    }),
  },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const getProject = defineOperation({
  id: 'getProject',
  summary: 'Reads a Project of a company the person belongs to, and whether they may delete it.',
  method: 'GET',
  path: '/api/companies/{companyId}/projects/{projectId}',
  bodyLimit: 1024,
  input: { params: OfProject },
  success: { status: 200, body: z.object({ project: Project }) },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const getProjectByName = defineOperation({
  id: 'getProjectByName',
  summary: 'Reads a Project by its name in the company’s addresses, as the read by id answers it.',
  method: 'GET',
  path: '/api/companies/{companyId}/projects/by-name/{project}',
  bodyLimit: 1024,
  input: { params: InCompany.extend({ project: ProjectAddressName }) },
  success: { status: 200, body: z.object({ project: Project }) },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const createProject = defineOperation({
  id: 'createProject',
  access: 'createProject',
  summary:
    'Creates a Project in a company, preparing the company’s database first when it has none.',
  method: 'POST',
  path: '/api/companies/{companyId}/projects',
  write: { kind: 'command', outside: 'The database is claimed as creating before Neon is asked.' },
  bodyLimit: 1024,
  input: { params: InCompany, body: Named },
  attemptKey: true,
  success: { status: 201, body: z.object({ project: Project }) },
  failures: [
    'NOT_FOUND',
    'PROJECT_NAME_TAKEN',
    'PROJECT_ADDRESS_TAKEN',
    'PROJECT_NAME_NO_ADDRESS',
    'COMPANY_SETUP_PENDING',
    'COMPANY_DATABASE_PREPARING',
    'IDEMPOTENCY_CONFLICT',
    'COMPANY_DATABASE_UNAVAILABLE',
    'SESSION_REQUIRED',
    'DATABASE_UNAVAILABLE',
  ],
})

export const deleteProject = defineOperation({
  id: 'deleteProject',
  summary:
    'Deletes a Project with its app, the app’s data and versions, for an owner or administrator who typed its name; the company’s database stays.',
  method: 'DELETE',
  path: '/api/companies/{companyId}/projects/{projectId}',
  write: {
    kind: 'command',
    outside: 'The Project is written as deleting before its app and database are removed.',
  },
  bodyLimit: 1024,
  input: { params: OfProject, body: Named },
  success: { status: 204 },
  failures: [
    'NOT_FOUND',
    'PROJECT_NAME_MISMATCH',
    'APP_VERSION_SENDING',
    'PROJECT_DELETION_PENDING',
    'SESSION_REQUIRED',
    'DATABASE_UNAVAILABLE',
  ],
})

/**
 * A person in the Projeto; `creator` marks who created it, whose row only an owner or administrator
 * takes. `mayRemove` is whether the viewer may take this row out, the Hub's one answer (code C26).
 */
export const ProjectPerson = z.object({
  personId: PersonId,
  name: z.string().min(1),
  email: Email,
  creator: z.boolean(),
  mayRemove: z.boolean(),
})
export type ProjectPerson = z.infer<typeof ProjectPerson>

/**
 * Who is in the Projeto, whether the viewer may give it and take it (who created it, an owner or an
 * administrator: part 2 of access, F1), and who builds and may still be given it: empty for a viewer
 * who may not, and for one who may, once everyone who builds is in.
 */
export const ProjectPeople = z.object({
  people: z.array(ProjectPerson),
  mayShare: z.boolean(),
  mayShareWith: z.array(z.object({ personId: PersonId, name: z.string().min(1), email: Email })),
})
export type ProjectPeople = z.infer<typeof ProjectPeople>

const OfProjectPerson = OfProject.extend({ personId: PersonId })

export const listProjectPeople = defineOperation({
  id: 'listProjectPeople',
  summary: 'Lists who is in a Projeto, marking who created it, and who builds and may be given it.',
  method: 'GET',
  path: '/api/companies/{companyId}/projects/{projectId}/people',
  bodyLimit: 1024,
  input: { params: OfProject },
  success: { status: 200, body: ProjectPeople },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const shareProject = defineOperation({
  id: 'shareProject',
  summary:
    'Gives a Projeto to a member who builds, for who created it, an owner or an administrator; a repeat answers as the first.',
  method: 'PUT',
  path: '/api/companies/{companyId}/projects/{projectId}/people/{personId}',
  write: { kind: 'command' },
  bodyLimit: 1024,
  input: { params: OfProjectPerson },
  success: { status: 204 },
  failures: ['NOT_FOUND', 'PROJECT_PERSON_NOT_BUILDER', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const unshareProject = defineOperation({
  id: 'unshareProject',
  summary:
    'Takes a person out of a Projeto and ends their sessions in its Prévia and app; who created it, only an owner or an administrator takes out.',
  method: 'DELETE',
  path: '/api/companies/{companyId}/projects/{projectId}/people/{personId}',
  write: { kind: 'command' },
  bodyLimit: 1024,
  input: { params: OfProjectPerson },
  success: { status: 204 },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})
