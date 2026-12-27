import type { Project } from '@conexus/contracts'
import { HostLabel, ProjectId, projectAddressNameOf } from '@conexus/contracts'
import { z } from 'zod'
import type { AppsDomain } from '../../infra/config/config.ts'
import type { ReadTx } from '../../infra/database/database.ts'
import type { MemberProof } from '../../platform/identity/index.ts'
import { addressesOf } from './hosts.ts'
import type { AppVersionsOf } from './ports.ts'

export const ProjectRow = z.object({
  id: ProjectId,
  name: z.string().min(1),
  createdAt: z.date(),
  hostLabel: HostLabel.nullable(),
})
export type ProjectRow = z.infer<typeof ProjectRow>

type ViewDeps = Readonly<{
  appVersionsOf: AppVersionsOf
  appsDomain: AppsDomain
}>

type Versions = Pick<Project, 'appVersion' | 'publishedVersion'>

export function summaryOf(
  row: ProjectRow,
  versions: Versions = { appVersion: null, publishedVersion: null },
) {
  const addressName = row.hostLabel === null ? null : projectAddressNameOf(row.hostLabel)
  return {
    ...{ id: row.id, name: row.name, createdAt: row.createdAt.toISOString(), addressName },
    ...versions,
  }
}

/** What the admitted viewer may do to a Project: the Hub's answer, never the screen's (code C26). */
export function rightsOf(admitted: MemberProof) {
  return { mayDelete: admitted.may('deleteProject'), mayPublish: admitted.may('publishAppVersion') }
}

export type Rights = ReturnType<typeof rightsOf>

export async function versionsOf(deps: ViewDeps, tx: ReadTx, projectId: ProjectId) {
  return (await deps.appVersionsOf(tx, [projectId])).get(projectId)
}

export function viewOf(
  deps: ViewDeps,
  input: { row: ProjectRow; rights: Rights; versions?: Versions | undefined },
): Project {
  const addresses = addressesOf(input.row.hostLabel, deps.appsDomain)
  return { ...summaryOf(input.row, input.versions), ...input.rights, ...addresses }
}
