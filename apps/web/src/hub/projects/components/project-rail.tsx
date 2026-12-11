import type { CompanyId, ProjectId } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import type { LinkProps } from '@tanstack/react-router'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import type { LucideIcon } from 'lucide-react'
import {
  DatabaseIcon,
  HammerIcon,
  InfoIcon,
  LayoutGridIcon,
  PlugIcon,
  UserPlusIcon,
  UsersIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { NavLink } from '../../../components/nav-main.tsx'
import { TeamSwitcherFace } from '../../../components/team-switcher.tsx'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
} from '../../../components/ui/sidebar.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { i18n } from '../../../platform/i18n.ts'
import { projectQuery } from '../api/queries.ts'
import { ProjectPicker } from './project-picker.tsx'

const company = getRouteApi('/_app/companies/$companyId')

type Scope = { companyId: CompanyId; projectId: ProjectId }

const ALL = 'ALL'

/**
 * The head of the sidebar inside a Projeto: its name, and the list to switch to another, with the
 * person's recent Projects first, then "Todos os projetos" (web W30). While the name loads it is a
 * skeleton; if the read fails it reads "Projeto" and the entries below still work.
 */
export function ProjectRailHead({ companyId, projectId }: Scope) {
  const { t } = useTranslation('projects')
  const { person } = company.useRouteContext()
  const navigate = useNavigate()
  const read = useQuery({ ...projectQuery(companyId, projectId), refetchOnMount: false })
  const name = read.isError ? i18n.t('projects:fallbackName') : read.data?.project.name
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <ProjectPicker<typeof ALL>
          companyId={companyId}
          label={t('rail.switch', { value: name ?? t('rail.loadingName') })}
          trigger={() => (
            <TeamSwitcherFace
              plate={(name ?? 'P').trim().charAt(0).toUpperCase()}
              title={name === undefined ? <Skeleton className="h-4 w-3/4" /> : name}
            />
          )}
          value={projectId}
          onPick={(value) =>
            void (value === ALL
              ? navigate({ to: '/companies/$companyId/projects', params: { companyId } })
              : navigate({
                  to: '/companies/$companyId/projects/$projectId',
                  params: { companyId, projectId: value },
                }))
          }
          before={[]}
          after={[{ value: ALL, label: t('allProjects') }]}
          recentFor={person.id}
        />
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

type RailItem = {
  to: LinkProps['to']
  label: string
  icon: LucideIcon
  needs?: 'viewAppData'
  exact?: true
}

const RAIL: readonly {
  group: string
  items: readonly RailItem[]
}[] = [
  {
    group: i18n.t('projects:rail.theApp'),
    items: [
      {
        to: '/companies/$companyId/projects/$projectId',
        label: i18n.t('projects:rail.build'),
        icon: HammerIcon,
        exact: true,
      },
    ],
  },
  {
    group: i18n.t('projects:rail.data'),
    items: [
      {
        to: '/companies/$companyId/projects/$projectId/integrations',
        label: i18n.t('projects:rail.integrations'),
        icon: PlugIcon,
      },
      {
        to: '/companies/$companyId/projects/$projectId/data',
        label: i18n.t('projects:rail.data'),
        icon: DatabaseIcon,
        needs: 'viewAppData',
      },
    ],
  },
  {
    group: i18n.t('projects:rail.theProject'),
    items: [
      {
        to: '/companies/$companyId/projects/$projectId/access',
        label: i18n.t('projects:whoUsesApp'),
        icon: UsersIcon,
      },
      {
        to: '/companies/$companyId/projects/$projectId/people',
        label: i18n.t('projects:people.title'),
        icon: UserPlusIcon,
      },
      {
        to: '/companies/$companyId/projects/$projectId/about',
        label: i18n.t('projects:about.title'),
        icon: InfoIcon,
      },
    ],
  },
]

/**
 * The entries of the Projeto's list, headed by "Todos os projetos", the way back to the list. Each
 * later entry is added by its step, never as "em breve" (web W31). The address of Construir is the
 * Projeto's own, so it is current only on that exact address.
 */
export function ProjectRailNav(scope: Scope) {
  const { t } = useTranslation('projects')
  const { may } = company.useRouteContext()
  return (
    <>
      <SidebarGroup>
        <SidebarMenu>
          <NavLink
            to="/companies/$companyId/projects"
            params={{ companyId: scope.companyId }}
            activeOptions={{ exact: true }}
            icon={LayoutGridIcon}
            label={t('allProjects')}
          />
        </SidebarMenu>
      </SidebarGroup>
      {RAIL.map(({ group, items }) => {
        const seen = items.filter((item) => item.needs === undefined || may[item.needs])
        return (
          <SidebarGroup key={group}>
            <SidebarGroupLabel>{group}</SidebarGroupLabel>
            <SidebarMenu>
              {seen.map((item) => (
                <NavLink
                  key={item.label}
                  to={item.to}
                  params={scope}
                  icon={item.icon}
                  label={item.label}
                  activeOptions={item.exact && { exact: true }}
                />
              ))}
            </SidebarMenu>
          </SidebarGroup>
        )
      })}
    </>
  )
}
