import type { LinkProps } from '@tanstack/react-router'
import { Link } from '@tanstack/react-router'
import type { LucideIcon } from 'lucide-react'
import type { ReactElement } from 'react'
import { Badge } from './ui/badge.tsx'
import { CURRENT, RailButton, RailLink, TileFace } from './ui/rail-tile.tsx'
import { SidebarMenuButton, SidebarMenuItem } from './ui/sidebar.tsx'

export type NavMainItem = {
  id: string
  label: string
  /** What the tile shows when it differs from the name (a soft hyphen marks where it may break). */
  shown?: string
  icon: LucideIcon
  /** The route's link to the section's first place. */
  link: ReactElement
  current: boolean
}

/** The rail's sections (shadcn `sidebar-07`'s `NavMain`), each a tile; the route says which is current. */
export function NavMain({ items }: { items: readonly NavMainItem[] }) {
  return items.map(({ id, ...item }) => <RailLink key={id} {...item} />)
}

/** A rail tile that acts instead of going somewhere, as "Buscar". */
export function NavAction(props: {
  label: string
  icon: LucideIcon
  keyshortcuts?: string
  onClick: () => void
}) {
  return (
    <RailButton aria-keyshortcuts={props.keyshortcuts} onClick={props.onClick}>
      <TileFace icon={props.icon} label={props.label} />
    </RailButton>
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
    /** The `detail` leads with a dot of this state's colour. */
    tone?: 'success' | 'warning' | 'danger'
    /** The place is current though the address says otherwise. */
    current?: boolean
  },
) {
  const { icon: Icon, label, detail, tone, current, ...link } = props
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
          <span className={tone ? 'grid min-w-0 gap-0.5' : 'grid min-w-0'}>
            <span className="truncate">{label}</span>
            {tone ? (
              <Badge tone={tone} className="max-w-full before:shrink-0">
                <span className="truncate">{detail}</span>
              </Badge>
            ) : (
              <span className="truncate text-fact">{detail}</span>
            )}
          </span>
        )}
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
