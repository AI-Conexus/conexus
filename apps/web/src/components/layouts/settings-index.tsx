import type { CompanyMay } from '@conexus/hub-api'
import type { LinkProps } from '@tanstack/react-router'
import type { LucideIcon } from 'lucide-react'
import { SearchIcon } from 'lucide-react'
import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { NavMainItem } from '../nav-main.tsx'
import { NavLink } from '../nav-main.tsx'
import { Empty } from '../states.tsx'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarInput,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '../ui/sidebar.tsx'

/** What a section's route declares in `staticData.section` (web W32). */
export type SectionMeta = {
  group: 'you' | 'company'
  label: string
  icon: LucideIcon
  /** One sentence under the page's title: what the section is for. */
  summary: string
  order: number
  keywords?: readonly string[]
  /** What the Hub must say the person may do for the section to show; the section's address answers not found otherwise. */
  needs?: keyof CompanyMay
}

export type SettingsSection = Pick<LinkProps, 'to' | 'params'> & SectionMeta

/** Lower case without accents, so "convite" finds "Convites". */
function folded(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

/** A place on its own line between the groups, such as Integrações; the route says if it is current. */
function Loose({ item }: { item: NavMainItem }) {
  const Icon = item.icon
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        tooltip={item.label}
        render={item.link}
        {...(item.current ? { 'aria-current': 'page', 'data-status': 'active' } : {})}
      >
        <Icon aria-hidden="true" />
        <span>{item.label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/**
 * The index of Configurações in the panel (web W32): a search over the sections' names and
 * keywords, the company's group named `groupName`, the `loose` places on their own line, then Você.
 * The sections come in the order given.
 */
export function SettingsIndex(props: {
  sections: readonly SettingsSection[]
  groupName: string
  loose: readonly NavMainItem[]
}) {
  const { t } = useTranslation('common')
  const [query, setQuery] = useState('')
  const wanted = folded(query.trim())
  const found = props.sections.filter((section) =>
    [section.label, ...(section.keywords ?? [])].some((word) => folded(word).includes(wanted)),
  )
  const loose = props.loose.filter((item) => folded(item.label).includes(wanted))
  const groups = [
    { group: 'company', name: props.groupName },
    { group: 'you', name: t('settings.you') },
  ] as const
  return (
    <>
      <div className="relative px-sm group-data-[collapsible=icon]:hidden">
        <SearchIcon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-md size-4 -translate-y-1/2 text-text-2"
        />
        <SidebarInput
          type="search"
          aria-label={t('settings.search')}
          placeholder={t('settings.search')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="pl-2xl"
        />
      </div>
      {found.length === 0 && loose.length === 0 && (
        <div className="px-md py-sm">
          <Empty>{t('settings.noSection')}</Empty>
        </div>
      )}
      {groups.map(({ group, name }) => {
        const shown = found.filter((section) => section.group === group)
        const after = group === 'company' && loose.length > 0 && (
          <SidebarGroup key="loose">
            <SidebarMenu>
              {loose.map((item) => (
                <Loose key={item.id} item={item} />
              ))}
            </SidebarMenu>
          </SidebarGroup>
        )
        if (shown.length === 0) return after || null
        return (
          <Fragment key={group}>
            <SidebarGroup>
              <SidebarGroupLabel title={name} className="block truncate leading-8">
                {name}
              </SidebarGroupLabel>
              <SidebarMenu>
                {shown.map((section) => (
                  <NavLink
                    key={section.label}
                    to={section.to}
                    params={section.params}
                    label={section.label}
                    icon={section.icon}
                  />
                ))}
              </SidebarMenu>
            </SidebarGroup>
            {after}
          </Fragment>
        )
      })}
    </>
  )
}
