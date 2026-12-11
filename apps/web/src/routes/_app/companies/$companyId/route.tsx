import type { CompanyId, CompanyMay, PersonId, ProjectId } from '@conexus/hub-api'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import type { LinkProps } from '@tanstack/react-router'
import { createFileRoute, Link, Outlet, useLocation, useParams } from '@tanstack/react-router'
import { BuildingIcon, FolderIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PanelTitle } from '../../../../components/app-sidebar.tsx'
import { HubLayout } from '../../../../components/layouts/hub-layout.tsx'
import { SettingsIndex } from '../../../../components/layouts/settings-index.tsx'
import type { NavMainItem } from '../../../../components/nav-main.tsx'
import { NavMain } from '../../../../components/nav-main.tsx'
import type { PaletteGroup } from '../../../../components/palette.tsx'
import type { SectionId } from '../../../../config/places.ts'
import { placeOf, placesFor, sectionOf, sectionsFor } from '../../../../config/places.ts'
import { DataTree } from '../../../../hub/copies/components/data-tree.tsx'
import { companyQuery } from '../../../../hub/identity/api/queries.ts'
import { AccountMenu } from '../../../../hub/identity/components/account-menu.tsx'
import { CompanySwitcher } from '../../../../hub/identity/components/company-switcher.tsx'
import { useCompanies } from '../../../../hub/identity/hooks/use-companies.ts'
import { useSettingsSections } from '../../../../hub/identity/hooks/use-settings-sections.ts'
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
import {
  rememberProject,
  useRecentProjects,
} from '../../../../hub/projects/components/recent-projects.tsx'
import { RecentProjectsList } from '../../../../hub/projects/components/recent-projects-list.tsx'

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

/**
 * A place's link; its address comes from `config/places.ts`, typed by the router's `LinkProps`. The
 * router marks it only on its exact address: which section is current is `sectionOf`'s to say, since
 * Início's address is a prefix of every other.
 */
function placeLink(link: Pick<LinkProps, 'to' | 'params'>) {
  return <Link {...link} activeOptions={{ exact: true }} />
}

/** The rail's sections of one slot, each a link to its first place for this person (web W36). */
function useSections(props: {
  companyId: CompanyId
  may: CompanyMay
  current: SectionId | undefined
  slot: 'top' | 'foot'
}): NavMainItem[] {
  const { t } = useTranslation('common')
  const reached = placesFor(props.may)
  return sectionsFor(props.may)
    .filter((section) => section.slot === props.slot)
    .flatMap((section) => {
      const entry = reached.find((place) => place.section === section.id)
      if (entry === undefined) return []
      return [
        {
          id: section.id,
          label: t(section.label),
          icon: section.icon,
          link: placeLink({ to: entry.to, params: { companyId: props.companyId } }),
          current: section.id === props.current,
        },
      ]
    })
}

/** Configurações' panel: its index, with Integrações on its own line between the groups. */
function SettingsPanel(props: { companyId: CompanyId; may: CompanyMay; pathname: string }) {
  const { t } = useTranslation('common')
  const { companyId, may, pathname } = props
  const { company } = useSuspenseQuery(companyQuery(companyId)).data
  const sections = useSettingsSections(companyId)
  const here = placeOf(pathname)?.id
  const loose = placesFor(may)
    .filter((place) => place.section === 'settings' && place.id !== 'settings')
    .map((place) => ({
      id: place.id,
      label: t(place.label),
      icon: place.icon,
      link: placeLink({ to: place.to, params: { companyId } }),
      current: place.id === here,
    }))
  return <SettingsIndex sections={sections} groupName={company.name} loose={loose} />
}

/** The panel of the current section; Início has none (web W30). */
function usePanel(props: {
  section: SectionId | undefined
  companyId: CompanyId
  personId: PersonId
  projectId: ProjectId | undefined
  may: CompanyMay
  pathname: string
}) {
  const { t } = useTranslation('common')
  const { section, companyId, projectId } = props
  if (section === 'apps' && projectId !== undefined) {
    return {
      head: <ProjectRailHead companyId={companyId} projectId={projectId} />,
      body: <ProjectRailNav companyId={companyId} projectId={projectId} />,
    }
  }
  if (section === 'apps') {
    return {
      head: <PanelTitle>{t('nav.sectionApps')}</PanelTitle>,
      body: <RecentProjectsList companyId={companyId} personId={props.personId} />,
    }
  }
  if (section === 'data') {
    return {
      head: <PanelTitle>{t('nav.companyData')}</PanelTitle>,
      body: <DataTree companyId={companyId} />,
    }
  }
  if (section === 'settings') {
    return {
      head: <PanelTitle>{t('nav.settingsShort')}</PanelTitle>,
      body: <SettingsPanel companyId={companyId} may={props.may} pathname={props.pathname} />,
    }
  }
  return undefined
}

/**
 * The palette's groups (web W36): the person's places from `placesFor`, the one filter the rail
 * reads; Configurações' sections; the recent Projetos, for whoever builds; and the other companies.
 */
function useSearch(props: {
  companyId: CompanyId
  personId: PersonId
  may: CompanyMay
  /** The recent Projetos are read only while the palette is open. */
  open: boolean
}): PaletteGroup[] {
  const { t } = useTranslation('common')
  const { companyId, may } = props
  const sections = useSettingsSections(companyId)
  const first = useQuery({
    ...projectsQuery(companyId, undefined),
    enabled: may.build && props.open,
  })
  const recent = useRecentProjects(companyId, props.personId, first.data?.projects)
  const { data } = useCompanies()
  const groups: PaletteGroup[] = [
    {
      id: 'places',
      heading: t('palette.goTo'),
      entries: placesFor(may).map((place) => ({
        id: place.id,
        label: t(place.label),
        icon: place.icon,
        link: placeLink({ to: place.to, params: { companyId } }),
      })),
    },
    {
      id: 'settings',
      heading: t('nav.settings'),
      entries: sections.map((section) => ({
        id: section.to ?? section.label,
        label: section.label,
        icon: section.icon,
        keywords: section.keywords,
        link: <Link to={section.to} params={section.params} />,
      })),
    },
  ]
  if (first.isSuccess) {
    groups.push({
      id: 'projects',
      heading: t('nav.projects'),
      entries: recent.map((project) => ({
        id: project.id,
        label: project.name,
        icon: FolderIcon,
        link: (
          <Link
            to="/companies/$companyId/projects/$projectId"
            params={{ companyId, projectId: project.id }}
          />
        ),
      })),
    })
  }
  groups.push({
    id: 'companies',
    heading: t('palette.companies'),
    entries: (data?.companies ?? [])
      .filter((row) => row.company.id !== companyId)
      .map((row) => ({
        id: row.company.id,
        label: row.company.name,
        icon: BuildingIcon,
        link: <Link to="/companies/$companyId" params={{ companyId: row.company.id }} />,
      })),
  })
  return groups
}

/** The company's frame: the rail of sections, and beside it the current section's panel (web W30). */
function HouseFrame() {
  const { companyId } = Route.useParams()
  const { person, may } = Route.useRouteContext()
  const projectId = useParams({ strict: false, select: (params) => params.projectId })
  useEffect(() => {
    if (projectId !== undefined) rememberProject({ personId: person.id, companyId, projectId })
  }, [person.id, companyId, projectId])
  const pathname = useLocation({ select: (location) => location.pathname })
  const current = sectionOf(pathname)
  const top = useSections({ companyId, may, current, slot: 'top' })
  const foot = useSections({ companyId, may, current, slot: 'foot' })
  const panel = usePanel({
    section: current,
    companyId,
    personId: person.id,
    projectId,
    may,
    pathname,
  })
  const menuNote = unreadNote(useUnread(companyId))
  const [searching, setSearching] = useState(false)
  const groups = useSearch({ companyId, personId: person.id, may, open: searching })
  return (
    <HubLayout
      home={
        <Link to="/companies/$companyId" params={{ companyId }} activeOptions={{ exact: true }} />
      }
      head={<CompanySwitcher current={companyId} />}
      sections={<NavMain items={top} />}
      foot={
        <>
          <NotificationBell companyId={companyId} />
          <NavMain items={foot} />
          <AccountMenu person={person} compact />
        </>
      }
      panel={panel}
      menuNote={menuNote}
      search={{ open: searching, onOpenChange: setSearching, groups }}
      compact={projectId !== undefined}
    >
      <Outlet />
    </HubLayout>
  )
}
