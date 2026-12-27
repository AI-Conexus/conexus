import type { CompanyId, PersonId, ProjectId } from '@conexus/contracts'
import { useMatches } from '@tanstack/react-router'
import { useEffect } from 'react'
import { rememberProject } from '../components/recent-projects.tsx'

/** The Projeto open below the company's frame, remembered as a recent one. */
export function useOpenProject(props: {
  personId: PersonId
  companyId: CompanyId
}): ProjectId | undefined {
  const { personId, companyId } = props
  // The Projeto open below, as its route resolved it from its address name.
  const projectId = useMatches({
    select: (matches) => {
      const context = matches.at(-1)?.context
      return context !== undefined && 'projectId' in context ? context.projectId : undefined
    },
  })
  useEffect(() => {
    if (projectId !== undefined) rememberProject({ personId, companyId, projectId })
  }, [personId, companyId, projectId])
  return projectId
}
