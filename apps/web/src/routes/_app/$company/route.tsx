import type { CompanyId, CompanyMay, CompanyNickname, PersonId, ProjectId } from '@conexus/hub-api'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import type { LinkProps } from '@tanstack/react-router'
import { createFileRoute, Link, Outlet, useLocation, useMatches } from '@tanstack/react-router'
import { BuildingIcon, FolderIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PanelTitle } from '../../../components/app-sidebar.tsx'
import { HubLayout } from '../../../components/layouts/hub-layout.tsx'
import { SettingsIndex } from '../../../components/layouts/settings-index.tsx'
import type { NavMainItem } from '../../../components/nav-main.tsx'
import { NavMain } from '../../../components/nav-main.tsx'
import type { PaletteGroup } from '../../../components/palette.tsx'
import type { SectionId } from '../../../config/places.ts'
import {
  PANELS,
  placeOf,
  placesFor,
  SECTIONS,
  sectionOf,
  sectionsFor,
} from '../../../config/places.ts'
import { DataPanel } from '../../../hub/copies/components/data-panel.tsx'
import { CatalogTree } from '../../../hub/copies/components/data-tree.tsx'
import { companyQuery } from '../../../hub/identity/api/queries.ts'
import { AccountMenu } from '../../../hub/identity/components/account-menu.tsx'
import { CompanySwitcher } from '../../../hub/identity/components/company-switcher.tsx'
import { useCompanies } from '../../../hub/identity/hooks/use-companies.ts'
import { useSettingsSections } from '../../../hub/identity/hooks/use-settings-sections.ts'
import {
  enterHouse,
  houseParams,
  rememberCompany,
} from '../../../hub/identity/utils/enter-company.ts'
import {
  NotificationBell,
  unreadNote,
  useUnread,
} from '../../../hub/notifications/components/bell.tsx'
import { projectsQuery } from '../../../hub/projects/api/queries.ts'
import { ProjectRailHead, ProjectRailNav } from '../../../hub/projects/components/project-rail.tsx'
import {
  rememberProject,
  useRecentProjects,
} from '../../../hub/projects/components/recent-projects.tsx'
import { RecentProjectsList } from '../../../hub/projects/components/recent-projects-list.tsx'
import { QueriesPanel } from '../../../hub/queries/components/queries-panel.tsx'

export const Route = createFileRoute('/_app/$company')({
  params: houseParams,
  beforeLoad: ({ context, params }) => enterHouse({ context, nickname: params.company }),
  // The sidebar's recent Projects read the first page before the frame mounts, so a page's loader
  // reading it too never has its fetch cancelled by the sidebar's observer coming and going. A
  // failure here is the sidebar's to show: its group goes away.
  loader: async ({ context }) => {
    if (!context.may.build) return
    await context.queryClient.prefetchQuery(projectsQuery(context.companyId, undefined))
  },
  onEnter: ({ context }) =>
    rememberCompany({ personId: context.person.id, companyId: context.companyId }),
  onStay: ({ context }) =>
    rememberCompany({ personId: context.person.id, companyId: context.companyId }),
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
  company: CompanyNickname
  may: CompanyMay
  current: SectionId | undefined
  slot: 'top' | 'foot'
}): NavMainItem[] {
  const { t } = useTranslation('common')
  const reached = placesFor(props.may)
  return sectionsFor(props.may)
    .filter((section) => section.slot === props.slot)
    .flatMap((section): NavMainItem[] => {
      const face = { id: section.id, label: t(section.label), icon: section.icon }
      if (section.status.kind === 'planned') {
        return [{ ...face, planned: section.status.card, current: false }]
      }
      const entry = reached.find((place) => place.section === section.id)
      if (entry === undefined) return []
      return [
        {
          ...face,
          link: placeLink({ to: entry.to, params: { company: props.company } }),
          current: section.id === props.current,
        },
      ]
    })
}

/** Configurações' panel: its index, with Integrações on its own line between the groups. */
function SettingsPanel(props: {
  companyId: CompanyId
  company: CompanyNickname
  may: CompanyMay
  pathname: string
}) {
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
      link: placeLink({ to: place.to, params: { company: props.company } }),
      current: place.id === here,
    }))
  return <SettingsIndex sections={sections} groupName={company.name} loose={loose} />
}

/** The panel of the current section; Início has none (web W30). */
function usePanel(props: {
  section: SectionId | undefined
  companyId: CompanyId
  company: CompanyNickname
  personId: PersonId
  projectId: ProjectId | undefined
  may: CompanyMay
  pathname: string
  onSearch: () => void
}) {
  const { t } = useTranslation('common')
  const { section, companyId, projectId } = props
  if (section === 'apps' && projectId !== undefined) {
    return {
      head: <ProjectRailHead companyId={companyId} projectId={projectId} />,
      body: <ProjectRailNav />,
    }
  }
  if (section === 'apps') {
    return {
      head: <PanelTitle>{t('nav.sectionApps')}</PanelTitle>,
      body: <RecentProjectsList companyId={companyId} personId={props.personId} />,
    }
  }
  const spec = section === undefined ? undefined : PANELS[section]
  const declared = SECTIONS.find((one) => one.id === section)
  if (section !== undefined && spec !== undefined && declared !== undefined) {
    const open = placeOf(props.pathname)
    const label = t(open?.panel === undefined ? declared.label : open.label)
    return {
      head: <PanelTitle>{label}</PanelTitle>,
      body: (
        <DataPanel
          section={section}
          spec={spec}
          label={t(declared.label)}
          companyId={companyId}
          company={props.company}
          may={props.may}
          current={open?.id}
          lent={{
            queriesPanel: (
              <QueriesPanel
                companyId={companyId}
                tables={(pick) => <CatalogTree companyId={companyId} pick={pick} />}
              />
            ),
          }}
          onSearch={props.onSearch}
        />
      ),
    }
  }
  if (section === 'settings') {
    return {
      head: <PanelTitle>{t('nav.settings')}</PanelTitle>,
      body: (
        <SettingsPanel
          companyId={companyId}
          company={props.company}
          may={props.may}
          pathname={props.pathname}
        />
      ),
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
  company: CompanyNickname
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
        link: placeLink({ to: place.to, params: { company: props.company } }),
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
            from="/$company"
            to="/$company/projects/$project"
            params={{ project: project.addressName ?? project.id }}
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
  const { company } = Route.useParams()
  const { companyId, person, may } = Route.useRouteContext()
  // The Projeto open below, as its route resolved it from its address name.
  const projectId = useMatches({
    select: (matches) => {
      const context = matches.at(-1)?.context
      return context !== undefined && 'projectId' in context ? context.projectId : undefined
    },
  })
  const fills = useMatches({ select: (matches) => matches.some((one) => one.staticData.fills) })
  useEffect(() => {
    if (projectId !== undefined) rememberProject({ personId: person.id, companyId, projectId })
  }, [person.id, companyId, projectId])
  const pathname = useLocation({ select: (location) => location.pathname })
  const current = sectionOf(pathname)
  const top = useSections({ company, may, current, slot: 'top' })
  const foot = useSections({ company, may, current, slot: 'foot' })
  const [searching, setSearching] = useState(false)
  const panel = usePanel({
    section: current,
    companyId,
    company,
    personId: person.id,
    projectId,
    may,
    pathname,
    onSearch: () => setSearching(true),
  })
  const menuNote = unreadNote(useUnread(companyId))
  const groups = useSearch({ companyId, company, personId: person.id, may, open: searching })
  return (
    <HubLayout
      home={<Link from="/$company" to="/$company" activeOptions={{ exact: true }} />}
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
      compact={projectId !== undefined || fills}
    >
      <Outlet />
    </HubLayout>
  )
}
