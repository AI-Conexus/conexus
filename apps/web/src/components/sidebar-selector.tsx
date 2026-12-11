import type { ReactNode } from 'react'
import { TeamSwitcherFace, TeamSwitcherHead } from './team-switcher.tsx'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu.tsx'
import { SidebarMenu, SidebarMenuItem, useSidebar } from './ui/sidebar.tsx'

/** The head of a sidebar: an icon tile and a title; with `children`, the menu to switch place. */
export function SidebarSelector({
  icon,
  title,
  label,
  children,
}: {
  icon: ReactNode
  title: ReactNode
  label?: string
  children?: ReactNode
}) {
  const { isMobile } = useSidebar()
  const trigger =
    children === undefined ? (
      <div className="flex h-12 items-center gap-sm group-data-[collapsible=icon]:px-0">
        <TeamSwitcherHead plate={icon} title={title} />
      </div>
    ) : (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<TeamSwitcherFace plate={icon} title={title} />}
          aria-label={label}
        />
        <DropdownMenuContent align="start" side={isMobile ? 'bottom' : 'right'}>
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  return (
    <SidebarMenu>
      <SidebarMenuItem>{trigger}</SidebarMenuItem>
    </SidebarMenu>
  )
}
