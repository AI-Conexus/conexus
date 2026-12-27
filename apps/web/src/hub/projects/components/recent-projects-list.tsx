import type { CompanyId, PersonId } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { FolderIcon, LayoutGridIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { NavLink } from '../../../components/nav-main.tsx'
import { SidebarGroup, SidebarGroupLabel, SidebarMenu } from '../../../components/ui/sidebar.tsx'
import { projectsQuery } from '../api/queries.ts'
import { useRecentProjects } from './recent-projects.tsx'

/**
 * The Apps panel (web W30): "Todos os projetos", then "Recentes", the Projetos this person opened in
 * this browser. While the first page is read, or when it fails, the recent group is not drawn.
 */
export function RecentProjectsList(props: { companyId: CompanyId; personId: PersonId }) {
  const { t } = useTranslation('common')
  const { companyId, personId } = props
  const first = useQuery(projectsQuery(companyId, undefined))
  const recent = useRecentProjects(companyId, personId, first.data?.projects)
  return (
    <>
      <SidebarGroup>
        <SidebarMenu>
          <NavLink
            from="/$company"
            to="/$company/projects"
            activeOptions={{ exact: true }}
            icon={LayoutGridIcon}
            label={t('allProjects', { ns: 'projects' })}
          />
        </SidebarMenu>
      </SidebarGroup>
      {first.isSuccess && recent.length > 0 && (
        <SidebarGroup>
          <SidebarGroupLabel>{t('nav.recent')}</SidebarGroupLabel>
          <SidebarMenu>
            {recent.map((project) => (
              <NavLink
                key={project.id}
                from="/$company"
                to="/$company/projects/$project"
                params={{ project: project.addressName ?? project.id }}
                icon={FolderIcon}
                label={project.name}
              />
            ))}
          </SidebarMenu>
        </SidebarGroup>
      )}
    </>
  )
}
