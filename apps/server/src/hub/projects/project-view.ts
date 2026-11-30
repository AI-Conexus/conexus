import type { CompanyId, PersonId, Project } from '@conexus/hub-api'
import { HostLabel, ProjectId } from '@conexus/hub-api'
import { z } from 'zod'
import type { AppsDomain } from '../../platform/config.ts'
import type { ReadTx } from '../../platform/database.ts'
import type { MemberProof } from '../identity/public.ts'
import { answererOf } from '../identity/public.ts'
import { addressesOf } from './hosts.ts'
import type { AppVersionsOf, PublishRequestOf } from './ports.ts'

export const ProjectRow = z.object({
  id: ProjectId,
  name: z.string().min(1),
  createdAt: z.date(),
  hostLabel: HostLabel.nullable(),
})
export type ProjectRow = z.infer<typeof ProjectRow>

type ViewDeps = Readonly<{
  appVersionsOf: AppVersionsOf
  publishRequestOf: PublishRequestOf
  appsDomain: AppsDomain
}>

type Versions = Pick<Project, 'appVersion' | 'publishedVersion'>

export function summaryOf(
  row: ProjectRow,
  versions: Versions = { appVersion: null, publishedVersion: null },
) {
  return { id: row.id, name: row.name, createdAt: row.createdAt.toISOString(), ...versions }
}

/** What the admitted viewer may do to a Project: the Hub's answer, never the screen's (code C26). */
export function rightsOf(admitted: MemberProof) {
  return {
    mayDelete: admitted.may('deleteProject'),
    mayPublish: admitted.may('publishAppVersion'),
    mayReassign: admitted.may('reassignApp'),
  }
}

export type Rights = ReturnType<typeof rightsOf>
export type Reader = { companyId: CompanyId; personId: PersonId; decides: boolean }

export async function appOf(deps: ViewDeps, tx: ReadTx, projectId: ProjectId, reader: Reader) {
  const numbers = (await deps.appVersionsOf(tx, [projectId])).get(projectId)
  const publishRequest = await deps.publishRequestOf(tx, { ...reader, projectId })
  if (numbers === undefined) return { versions: undefined, publishRequest, unanswered: false }
  const { publishedBy, ...versions } = numbers
  const unanswered =
    versions.publishedVersion !== null &&
    (await answererOf(tx, reader.companyId, publishedBy)) === undefined
  return { versions, publishRequest, unanswered }
}

export type AppOf = Awaited<ReturnType<typeof appOf>>

export function viewOf(
  deps: ViewDeps,
  input: { row: ProjectRow; rights: Rights; app?: AppOf },
): Project {
  const publishRequest = input.app?.publishRequest ?? null
  const shown = {
    publishRequest,
    unanswered: input.app?.unanswered ?? false,
    ...addressesOf(input.row.hostLabel, deps.appsDomain),
  }
  return { ...summaryOf(input.row, input.app?.versions), ...input.rights, ...shown }
}
