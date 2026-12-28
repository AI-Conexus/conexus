import { createFileRoute, Link, Outlet, useLocation } from '@tanstack/react-router'
import { BuildingIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PanelTitle } from '../../../components/app-sidebar.tsx'
import { HubLayout } from '../../../components/layouts/hub-layout.tsx'
import { NavLink, NavMain } from '../../../components/nav-main.tsx'
import type { PaletteGroup } from '../../../components/palette.tsx'
import { SidebarGroup, SidebarMenu } from '../../../components/ui/sidebar.tsx'
import type { CentralPlace } from '../../../config/places.ts'
import { CENTRAL_PLACES } from '../../../config/places.ts'
import { AccountMenu } from '../../../features/identity/components/account-menu.tsx'
import { useCompanies } from '../../../features/identity/hooks/use-companies.ts'
import { CentralHeader } from '../../../features/operations/components/central-header.tsx'
import { CompaniesPanel } from '../../../features/operations/components/companies-panel.tsx'
import { operatorOnly } from '../../../features/operations/utils/guard.ts'

/** The Central on the d2 shell; to anyone but the operator it is not found (S11). */
export const Route = createFileRoute('/_app/operations')({
  beforeLoad: operatorOnly,
  component: CentralFrame,
})

/** The Central's place an address is on: its own address or one below it. */
function placeOf(pathname: string): CentralPlace | undefined {
  return CENTRAL_PLACES.find(
    (place) => pathname === place.to || pathname.startsWith(`${place.to}/`),
  )
}

/** The palette's groups in the Central: its places, and the operator's own companies (web W36). */
function useSearch(): PaletteGroup[] {
  const { t } = useTranslation('common')
  const { data } = useCompanies()
  return [
    {
      id: 'places',
      heading: t('palette.goTo'),
      entries: CENTRAL_PLACES.map((place) => ({
        id: place.id,
        label: t(place.label),
        icon: place.icon,
        link: <Link to={place.to} />,
      })),
    },
    {
      id: 'companies',
      heading: t('palette.companies'),
      entries: (data?.companies ?? []).map((row) => ({
        id: row.company.id,
        label: row.company.name,
        icon: BuildingIcon,
        link: <Link to="/companies/$companyId" params={{ companyId: row.company.id }} />,
      })),
    },
  ]
}

/**
 * The Central's frame (web W30): the same rail as a company's, with the Central's plate, its places
 * and the account. The mark leads to `/`, which opens the last company or, for an operator with
 * none, the Central.
 */
function CentralFrame() {
  const { t } = useTranslation('common')
  const { person } = Route.useRouteContext()
  const here = placeOf(useLocation({ select: (location) => location.pathname }))
  const items = CENTRAL_PLACES.map((place) => ({
    id: place.id,
    label: t(place.label),
    icon: place.icon,
    link: <Link to={place.to} />,
    current: place === here,
  }))
  const panel = here && {
    head: <PanelTitle>{t(here.label)}</PanelTitle>,
    body:
      here.id === 'clients' ? (
        <CompaniesPanel />
      ) : (
        <SidebarGroup>
          <SidebarMenu>
            <NavLink to={here.to} label={t(here.label)} icon={here.icon} />
          </SidebarMenu>
        </SidebarGroup>
      ),
  }
  const [searching, setSearching] = useState(false)
  const groups = useSearch()
  return (
    <HubLayout
      home={<Link to="/" activeOptions={{ exact: true }} />}
      head={<CentralHeader />}
      sections={<NavMain items={items} />}
      foot={<AccountMenu person={person} compact />}
      panel={panel}
      search={{ open: searching, onOpenChange: setSearching, groups }}
      compact={false}
    >
      <Outlet />
    </HubLayout>
  )
}
