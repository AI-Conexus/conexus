import type { CompanyMay, CompanyNickname } from '@conexus/hub-api'
import type { LinkProps } from '@tanstack/react-router'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '../../../components/ui/sidebar.tsx'
import { placesFor } from '../../../config/places.ts'

const BLOCKS = [
  { id: 'explore', label: 'nav.exploreGroup' },
  { id: 'transform', label: 'nav.transformGroup' },
  { id: 'bring', label: 'nav.bringGroup' },
] as const

function placeLink(link: Pick<LinkProps, 'to' | 'params'>) {
  return <Link {...link} activeOptions={{ exact: link.to === '/$company/data' }} />
}

export function DataNavigation(props: { company: CompanyNickname; may: CompanyMay }) {
  const { t } = useTranslation('common')
  const places = placesFor(props.may).filter((place) => place.section === 'data')
  const overview = places.find((place) => place.id === 'data')
  return (
    <nav aria-label={t('nav.sectionData')} className="flex flex-col">
      {overview !== undefined && (
        <div className="p-sm">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                render={placeLink({ to: overview.to, params: { company: props.company } })}
              >
                {t(overview.label)}
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </div>
      )}
      {BLOCKS.map((block) => {
        const inBlock = places.filter((place) => place.block === block.id)
        if (inBlock.length === 0) return null
        return (
          <SidebarGroup key={block.id} role="group" aria-labelledby={`data-${block.id}-group`}>
            <SidebarGroupLabel id={`data-${block.id}-group`}>{t(block.label)}</SidebarGroupLabel>
            <SidebarMenu>
              {inBlock.map((place) => (
                <SidebarMenuItem key={place.id}>
                  <SidebarMenuButton
                    render={placeLink({ to: place.to, params: { company: props.company } })}
                  >
                    {t(place.label)}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        )
      })}
    </nav>
  )
}
