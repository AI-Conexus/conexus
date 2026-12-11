import { SearchIcon } from 'lucide-react'
import type { ReactElement, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ConexusMark } from '../brand/mark.tsx'
import { NavAction } from './nav-main.tsx'
import { Sidebar, SidebarContent, SidebarHeader, useSidebar } from './ui/sidebar.tsx'
import { PanelCollapse, SidebarBrand, SidebarSections } from './ui/sidebar-brand.tsx'

type HubPanel = {
  /** The panel's top line: a title, or a switcher (a Projeto's, the Central's). */
  head: ReactNode
  body: ReactNode
}

/** The sidebar's slots, which `HubLayout` passes through from the layout route. */
export type AppSidebarProps = {
  /** The rail under the mark: the company's switcher, or the Central's plate. */
  head: ReactNode
  /** The rail's sections. */
  sections: ReactNode
  /** The rail's foot, under "Buscar": notices, settings and the account. */
  foot: ReactNode
  /** The panel beside the rail; absent, there is no panel, no collapse button and no touch button. */
  panel?: HubPanel
  /** The mark's link to Início, given by the route (web W5). */
  home: ReactElement
}

/** "Buscar", first in the rail's foot: it opens the palette, leaving the phone's drawer first. */
function SearchTile({ onSearch }: { onSearch: () => void }) {
  const { t } = useTranslation('common')
  const { setOpenMobile } = useSidebar()
  return (
    <NavAction
      label={t('nav.search')}
      icon={SearchIcon}
      keyshortcuts="Control+K Meta+K"
      onClick={() => {
        setOpenMobile(false)
        onSearch()
      }}
    />
  )
}

/**
 * The sidebar of the d2 shell (shadcn's `sidebar-07` name): on the rail the Conexus mark, the
 * `head` below it, the `sections`, and in the foot "Buscar" and the route's `foot`; beside it the
 * area's panel, when it has one, with the collapse button at the end of its top line, shown near.
 * Everything inside comes from the layout route (web W5).
 */
export function AppSidebar({
  head,
  sections,
  foot,
  panel,
  home,
  onSearch,
}: AppSidebarProps & { onSearch: () => void }) {
  const { t } = useTranslation('common')
  const rail = {
    top: (
      <>
        <SidebarBrand render={home} collapsible={panel !== undefined}>
          <ConexusMark size={24} />
        </SidebarBrand>
        <div className="flex w-full flex-col items-center gap-sm">
          {head}
          <div aria-hidden="true" className="h-px w-10 bg-line" />
        </div>
        <SidebarSections>{sections}</SidebarSections>
      </>
    ),
    foot: (
      <>
        <SearchTile onSearch={onSearch} />
        {foot}
      </>
    ),
  }
  return (
    <Sidebar label={t('frame.navigation')} rail={rail}>
      {panel && (
        <>
          <SidebarHeader className="group/head min-h-15 flex-row items-center gap-xs">
            <div className="min-w-0 flex-1">{panel.head}</div>
            <PanelCollapse />
          </SidebarHeader>
          <SidebarContent>{panel.body}</SidebarContent>
        </>
      )}
    </Sidebar>
  )
}

/** A panel's top line when it is a title: the area's name, as Dados' "Dados da empresa". */
export function PanelTitle({ children }: { children: ReactNode }) {
  return <h2 className="truncate px-sm text-title leading-8 text-text">{children}</h2>
}
