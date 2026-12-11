import type { ReactElement, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ConexusMark } from '../brand/mark.tsx'
import { Sidebar, SidebarContent, SidebarHeader } from './ui/sidebar.tsx'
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
  /** The rail's foot: notices, settings and the account. */
  foot: ReactNode
  /** The panel beside the rail; absent, there is no panel, no collapse button and no touch button. */
  panel?: HubPanel
  /** The mark's link to Início, given by the route (web W5). */
  home: ReactElement
}

/**
 * The sidebar of the d2 shell (shadcn's `sidebar-07` name): on the rail the Conexus mark, the
 * `head` below it, the `sections` and the `foot`; beside it the area's panel, when it has one, with
 * the collapse button at the right of its top line.
 * Everything inside comes from the layout route (web W5).
 */
export function AppSidebar({ head, sections, foot, panel, home }: AppSidebarProps) {
  const { t } = useTranslation('common')
  const rail = {
    top: (
      <>
        <SidebarBrand render={home} collapsible={panel !== undefined}>
          <ConexusMark size={24} />
        </SidebarBrand>
        {head}
        <SidebarSections>{sections}</SidebarSections>
      </>
    ),
    foot,
  }
  return (
    <Sidebar label={t('frame.navigation')} rail={rail}>
      {panel && (
        <>
          <SidebarHeader className="flex-row items-center gap-xs">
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
