import type { CompanyId, PersonId, ProjectSummary } from '@conexus/contracts'
import { ProjectId } from '@conexus/contracts'
import { useQueries } from '@tanstack/react-query'
import { HubFailure } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import type { RememberedList } from '../../../platform/remembered.ts'
import { remember, useRecalled } from '../../../platform/remembered.ts'
import { projectQuery } from '../api/queries.ts'

const SHOWN = 5

type Recent = Pick<ProjectSummary, 'id' | 'name' | 'addressName'>

function listOf(companyId: CompanyId): RememberedList<typeof ProjectId> {
  return { name: `projects.${companyId}`, id: ProjectId, keep: SHOWN }
}

export function rememberProject(input: {
  personId: PersonId
  companyId: CompanyId
  projectId: ProjectId
}): void {
  remember({ list: listOf(input.companyId), personId: input.personId, id: input.projectId })
}

/**
 * Up to five ids remembered in this browser, each with its name from the pages read or from
 * `projectQuery`; one the Hub no longer finds (`NOT_FOUND`) leaves, one still being read waits.
 * With `loaded` undefined the first page is still on its way, so nothing is read yet.
 */
export function useRecentProjects(
  companyId: CompanyId,
  personId: PersonId,
  loaded: readonly ProjectSummary[] | undefined,
): readonly Recent[] {
  const opened = useRecalled({ list: listOf(companyId), personId }).slice(0, SHOWN)
  const known = loaded ?? []
  const outside =
    loaded === undefined ? [] : opened.filter((id) => !known.some((project) => project.id === id))
  const reads = useQueries({ queries: outside.map((id) => projectQuery(companyId, id)) })
  return opened.flatMap((id): Recent[] => {
    const listed = known.find((project) => project.id === id)
    if (listed !== undefined) return [listed]
    const read = reads[outside.indexOf(id)]
    if (read === undefined || read.isPending) return []
    if (read.isSuccess) return [read.data.project]
    return read.error instanceof HubFailure && read.error.code === 'NOT_FOUND'
      ? []
      : [{ id, name: i18n.t('projects:fallbackName'), addressName: null }]
  })
}
