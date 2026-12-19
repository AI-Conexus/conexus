import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import type { LucideIcon } from 'lucide-react'
import type { ComponentProps, ReactElement, ReactNode } from 'react'
import { cn } from '../../platform/cn.ts'

/**
 * A rail tile (design `rail-tile`): the place's icon in a 40x32px box with its name under it, as
 * the approved shell draws it; the current one has its icon lit and `aria-current="page"` (design
 * V5, V19). The whole tile, as wide as the rail (72px), is the target, so touch reaches 44px without drawing larger.
 */
const railTile =
  'group/tile flex w-sidebar-icon flex-col items-center gap-0.5 rounded-control text-eyebrow tracking-tighter text-text-2 hover:text-text data-[status=active]:text-text'

const railIcon =
  'relative grid h-8 w-10 place-items-center rounded-control group-hover/tile:bg-surface-3 group-data-[status=active]/tile:frame-current group-data-[status=active]/tile:text-accent-text dark:group-data-[status=active]/tile:text-accent-to [&_svg]:size-5 [&_svg]:shrink-0'

/** What a rail tile holds: the icon (with a badge on its corner, as the bell's count), then the name. */
export function TileFace(props: { icon: LucideIcon; label: string; badge?: ReactNode }) {
  const { icon: Icon, label, badge } = props
  return (
    <>
      <span data-slot="rail-icon" className={railIcon}>
        <Icon aria-hidden="true" />
        {badge}
      </span>
      <span className="max-w-full px-1 text-center hyphens-manual break-words">{label}</span>
    </>
  )
}

/** What the router marks the current place with, as a link outside its own matching has to say it. */
export const CURRENT = { 'aria-current': 'page', 'data-status': 'active' } as const

/** A rail tile that goes somewhere: `link` is the route's link, the tile its look. */
export function RailLink(props: {
  link: ReactElement
  icon: LucideIcon
  label: string
  current: boolean
}) {
  return useRender({
    defaultTagName: 'a',
    render: props.link,
    props: mergeProps<'a'>(
      {
        className: railTile,
        ...(props.current ? CURRENT : {}),
      },
      { children: <TileFace icon={props.icon} label={props.label} /> },
    ),
  })
}

/**
 * A section still to be built (web W36), held by its card: in its position, muted and inert, with
 * no address, so out of the Tab order.
 */
export function RailPlanned(props: { icon: LucideIcon; label: string; card: string }) {
  return (
    // biome-ignore lint/a11y/useValidAnchor: a planned section has no address yet, by design
    <a
      role="link"
      aria-disabled="true"
      tabIndex={-1}
      data-planned={props.card}
      className={cn(railTile, 'pointer-events-none opacity-50')}
    >
      <TileFace icon={props.icon} label={props.label} />
    </a>
  )
}

/** A rail tile that is a button: the base of `NavAction` and of the bell's trigger. */
export function RailButton({ className, ...props }: ComponentProps<'button'>) {
  return <button type="button" className={cn(railTile, className)} {...props} />
}
