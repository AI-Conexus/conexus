import type { CompanyId } from '@conexus/hub-api'
import { createFileRoute, Link, Outlet, useMatches, useParams } from '@tanstack/react-router'
import { DatabaseIcon, FolderIcon, HouseIcon, PlugIcon, SettingsIcon } from 'lucide-react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { HubLayout } from '../../../../components/layouts/hub-layout.tsx'
import { SidebarRailButton } from '../../../../components/sidebar-rail-button.tsx'
import { DataTree } from '../../../../hub/copies/components/data-tree.tsx'
import { AccountMenu } from '../../../../hub/identity/components/account-menu.tsx'
import { CompanySwitcher } from '../../../../hub/identity/components/company-switcher.tsx'
import { companyEntry, enterHouse } from '../../../../hub/identity/utils/enter-company.ts'
import {
  NotificationBell,
  unreadNote,
  useUnread,
} from '../../../../hub/notifications/components/bell.tsx'
import { projectsQuery } from '../../../../hub/projects/api/queries.ts'
import {
  ProjectRailHead,
  ProjectRailNav,
} from '../../../../hub/projects/components/project-rail.tsx'
import { rememberProject } from '../../../../hub/projects/components/recent-projects.tsx'
import { i18n } from '../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId')({
  ...companyEntry,
  beforeLoad: ({ context, params }) => enterHouse({ context, companyId: params.companyId }),
  // The sidebar's recent Projects read the first page before the frame mounts, so a page's loader
  // reading it too never has its fetch cancelled by the sidebar's observer coming and going. A
  // failure here is the sidebar's to show: its group goes away.
  loader: async ({ context, params }) => {
    if (!context.may.build) return
    await context.queryClient.prefetchQuery(projectsQuery(params.companyId, undefined))
  },
  component: HouseFrame,
})

/** The rail's places at the top: Início, Projetos for whoever builds, Integrações and Dados. */
function RailPlaces(props: { companyId: CompanyId; builds: boolean }) {
  const { t } = useTranslation('common')
  const { companyId, builds } = props
  const params = { companyId }
  return (
    <>
      <SidebarRailButton
        to="/companies/$companyId"
        params={params}
        icon={HouseIcon}
        label={t('nav.home')}
        activeOptions={{ exact: true }}
      />
      {builds && (
        <SidebarRailButton
          to="/companies/$companyId/projects"
          params={params}
          icon={FolderIcon}
          label={t('nav.projects')}
        />
      )}
      <SidebarRailButton
        to="/companies/$companyId/integrations"
        params={params}
        icon={PlugIcon}
        label={t('nav.integrations')}
      />
      <SidebarRailButton
        to="/companies/$companyId/data"
        params={params}
        icon={DatabaseIcon}
        label={t('nav.data')}
      />
    </>
  )
}

/** The company's frame: the rail of places, and beside it the panel, which inside a Projeto is the Projeto's own (web W30). */
function HouseFrame() {
  const { t } = useTranslation('common')
  const { companyId } = Route.useParams()
  const { person, may } = Route.useRouteContext()
  const projectId = useParams({ strict: false, select: (params) => params.projectId })
  useEffect(() => {
    if (projectId !== undefined) rememberProject({ personId: person.id, companyId, projectId })
  }, [person.id, companyId, projectId])
  const inData = useMatches({
    select: (matches) => matches.at(-1)?.staticData.place === i18n.t('copies:title'),
  })
  const menuNote = unreadNote(useUnread(companyId))
  const foot = (
    <>
      <SidebarRailButton
        to="/companies/$companyId/settings"
        params={{ companyId }}
        icon={SettingsIcon}
        label={t('nav.settings')}
      />
      <NotificationBell companyId={companyId} />
      <AccountMenu person={person} compact />
    </>
  )
  const panel =
    projectId !== undefined
      ? {
          head: <ProjectRailHead companyId={companyId} projectId={projectId} />,
          body: <ProjectRailNav companyId={companyId} projectId={projectId} />,
        }
      : inData
        ? { head: null, body: <DataTree companyId={companyId} /> }
        : undefined
  return (
    <HubLayout
      home={
        <Link to="/companies/$companyId" params={{ companyId }} activeOptions={{ exact: true }} />
      }
      head={<CompanySwitcher current={companyId} />}
      sections={<RailPlaces companyId={companyId} builds={may.build} />}
      foot={foot}
      panel={panel}
      menuNote={menuNote}
      compact={projectId !== undefined}
    >
      <Outlet />
    </HubLayout>
  )
}
