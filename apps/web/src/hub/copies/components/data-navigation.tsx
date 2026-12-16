import type { CompanyId, CompanyMay, CompanyNickname } from '@conexus/hub-api'
import type { LinkProps } from '@tanstack/react-router'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../../components/ui/badge.tsx'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '../../../components/ui/sidebar.tsx'
import { placesFor } from '../../../config/places.ts'
import { i18n } from '../../../platform/i18n.ts'
import { useTreatedTables } from '../../treatment/api/queries.ts'

const BLOCKS = [
  { id: 'explore', label: 'nav.exploreGroup' },
  { id: 'transform', label: 'nav.transformGroup' },
  { id: 'bring', label: 'nav.bringGroup' },
] as const

function placeLink(link: Pick<LinkProps, 'to' | 'params'>) {
  return <Link {...link} activeOptions={{ exact: link.to === '/$company/data' }} />
}

export function DataNavigation(props: {
  companyId: CompanyId
  company: CompanyNickname
  may: CompanyMay
}) {
  const { t } = useTranslation('common')
  const places = placesFor(props.may).filter((place) => place.section === 'data')
  const treated = useTreatedTables(
    props.companyId,
    props.may.proposeTreatment || props.may.approveTreatment,
  )
  const waiting =
    treated.data?.tables.filter((one) => one.layer === 'gold' && one.proposal !== null).length ?? 0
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
                    <span className="flex min-w-0 flex-1 items-center justify-between gap-sm">
                      {t(place.label)}
                      {place.id === 'treatments' && waiting > 0 && (
                        <Badge
                          tone="warning"
                          aria-label={i18n.t('treatment:page.waitingCount', { count: waiting })}
                        >
                          {waiting}
                        </Badge>
                      )}
                    </span>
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
