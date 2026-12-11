import type { LinkProps } from '@tanstack/react-router'
import { Link } from '@tanstack/react-router'
import type { LucideIcon } from 'lucide-react'
import { railTile } from './nav-main.tsx'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip.tsx'

/**
 * A place in the rail (web W30): a 40px tile with the place's icon, its name a tooltip and the
 * accessible name. The current one has a lighter fill, its icon in ipê and `aria-current="page"`
 * (design V5); the Link's own active state says which, matching by prefix
 * unless `exact`. On touch it reaches 44px without drawing larger.
 */
export function SidebarRailButton(
  props: Pick<LinkProps, 'to' | 'params' | 'search' | 'activeOptions'> & {
    label: string
    icon: LucideIcon
  },
) {
  const { label, icon: Icon, ...link } = props
  return (
    <Tooltip>
      <TooltipTrigger render={<Link {...link} aria-label={label} className={railTile} />}>
        <Icon aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}
