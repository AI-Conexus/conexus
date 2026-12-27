import type { CompanyId } from '@conexus/contracts'
import { ProjectAddressName, ProjectId } from '@conexus/contracts'
import type { QueryClient } from '@tanstack/react-query'
import type { ParsedLocation } from '@tanstack/react-router'
import { notFound, redirect } from '@tanstack/react-router'
import { idOrNotFound, readOrMissing, readOrNotFound } from '../../../platform/hub.ts'
import { projectByNameQuery, projectQuery } from '../api/queries.ts'

/** What a Projeto's address holds: its address name, or its id (from before, or with no name). */
type ProjectAddress = ProjectAddressName | ProjectId

type Entry = {
  context: { queryClient: QueryClient; companyId: CompanyId }
  params: { project: ProjectAddress }
  location: ParsedLocation
}

/**
 * The guard of every route of a Projeto, at `/<nickname>/projects/<address name>` (#2136). The name
 * is fixed (decision 0024), so it is resolved once and the screens read the id from the route's
 * context. An address that holds the id, from before or of a Projeto made with no app address, is
 * read by the id only when no Projeto has it as its name; one that has a name goes to its address.
 */
export async function enterProject(input: Entry): Promise<{ projectId: ProjectId }> {
  const { queryClient, companyId } = input.context
  const { project } = input.params
  const name = ProjectAddressName.safeParse(project)
  const named = name.success
    ? await readOrMissing(queryClient.ensureQueryData(projectByNameQuery(companyId, name.data)))
    : undefined
  if (named !== undefined) return { projectId: named.project.id }
  const id = ProjectId.safeParse(project)
  if (!id.success) throw notFound()
  const read = await readOrNotFound(queryClient.query(projectQuery(companyId, id.data)))
  const { addressName } = read.project
  if (addressName === null) return { projectId: id.data }
  const href = input.location.href.replace(`/projects/${project}`, `/projects/${addressName}`)
  throw redirect({ href, replace: true })
}

/** The options of every route of a Projeto: its `$project`, which only a name or an id can be. */
export const projectEntry = {
  params: {
    parse: (raw: { project: string }): { project: ProjectAddress } => ({
      project:
        ProjectId.safeParse(raw.project).data ?? idOrNotFound(ProjectAddressName, raw.project),
    }),
    stringify: (p: { project: ProjectAddress }) => p,
  },
  beforeLoad: enterProject,
}
