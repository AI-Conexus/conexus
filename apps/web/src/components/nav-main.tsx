import type { LinkProps } from '@tanstack/react-router'
import { Link } from '@tanstack/react-router'
import type { LucideIcon } from 'lucide-react'
import type { ReactElement } from 'react'
import { SidebarMenuButton, SidebarMenuItem } from './ui/sidebar.tsx'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip.tsx'

/**
 * A rail tile (design `rail-tile`): 40px with the place's icon, its name the tooltip and the
 * accessible name; the current one has its icon lit and `aria-current="page"` (design V5, V19). On
 * touch it reaches 44px without drawing larger.
 */
const railTile =
  'relative flex size-10 shrink-0 items-center justify-center rounded-control text-text-2 hover:bg-surface-3 hover:text-text data-[status=active]:frame-current data-[status=active]:text-accent-text dark:data-[status=active]:text-accent-to pointer-coarse:after:absolute pointer-coarse:after:top-1/2 pointer-coarse:after:left-1/2 pointer-coarse:after:size-11 pointer-coarse:after:-translate-1/2 [&_svg]:size-5 [&_svg]:shrink-0'

export type NavMainItem = {
  id: string
  label: string
  icon: LucideIcon
  /** The route's link to the section's first place. */
  link: ReactElement
  current: boolean
}

const CURRENT = { 'aria-current': 'page', 'data-status': 'active' } as const

/** The rail's sections (shadcn `sidebar-07`'s `NavMain`), each a tile; the route says which is current. */
export function NavMain({ items }: { items: readonly NavMainItem[] }) {
  return items.map(({ id, label, icon: Icon, link, current }) => (
    <Tooltip key={id}>
      <TooltipTrigger
        render={link}
        aria-label={label}
        className={railTile}
        {...(current ? CURRENT : {})}
      >
        <Icon aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  ))
}

/** A rail tile that acts instead of going somewhere, as "Buscar": its name is the tooltip too. */
export function NavAction(props: {
  label: string
  icon: LucideIcon
  keyshortcuts?: string
  onClick: () => void
}) {
  const { label, icon: Icon } = props
  return (
    <Tooltip>
      <TooltipTrigger
        render={<button type="button" />}
        aria-label={label}
        aria-keyshortcuts={props.keyshortcuts}
        className={railTile}
        onClick={props.onClick}
      >
        <Icon aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

/**
 * One place of a panel's list (design `nav-item`); the router marks the current one. A `detail`
 * goes on a second line, as a client's state under its name.
 */
export function NavLink(
  props: Pick<LinkProps, 'from' | 'to' | 'params' | 'search' | 'activeOptions'> & {
    icon?: LucideIcon
    label: string
    detail?: string
    /** The place is current though the address says otherwise. */
    current?: boolean
  },
) {
  const { icon: Icon, label, detail, current, ...link } = props
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        tooltip={label}
        size={detail === undefined ? 'default' : 'lg'}
        aria-label={detail === undefined ? undefined : `${label}, ${detail}`}
        render={<Link {...link} inactiveProps={current ? CURRENT : {}} />}
      >
        {Icon && <Icon aria-hidden="true" />}
        {detail === undefined ? (
          <span>{label}</span>
        ) : (
          <span className="grid min-w-0">
            <span className="truncate">{label}</span>
            <span className="truncate text-fact">{detail}</span>
          </span>
        )}
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
