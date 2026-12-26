import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import type { VariantProps } from 'class-variance-authority'
import { ChevronRightIcon } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from '../../platform/cn.ts'
import { CollapsibleTrigger } from './collapsible.tsx'
import { menuButton } from './sidebar.tsx'

// The branches of a tree in the sidebar, copied from shadcn's base-nova `sidebar` with its tokens
// changed as there: an item's second control, the arrow that opens its branch (the `Collapsible`
// inside `SidebarMenuSub` of block `sidebar-11`), and the list under an item, with no line.

/** The button before an action looks for this to keep its text clear of it. */
const ACTION_MARK = { 'data-sidebar': 'menu-action' }

/** A second control of an item, at its end: it does not follow the item's link. */
function SidebarMenuAction({
  render,
  className,
  ...props
}: useRender.ComponentProps<'button'> & ComponentProps<'button'>) {
  return useRender({
    defaultTagName: 'button',
    props: mergeProps<'button'>(
      {
        type: 'button',
        ...ACTION_MARK,
        className: cn(
          'absolute top-0 right-0 flex h-row-dense w-8 items-center justify-center rounded-control text-text-2 transition-colors duration-row hover:bg-surface-4 hover:text-text pointer-coarse:h-11 pointer-coarse:w-11 group-data-[collapsible=icon]:hidden [&_svg]:size-4 [&_svg]:shrink-0',
          className,
        ),
      },
      props,
    ),
    render,
    state: { slot: 'sidebar-menu-action' },
  })
}

/**
 * The arrow before an item's name, inside its `Collapsible`: it opens and closes only that branch
 * (`aria-expanded`), and the item's link, after it, keeps the address.
 */
export function SidebarMenuArrow(props: { label: string; open: boolean }) {
  return (
    <CollapsibleTrigger
      // Above the link after it, which is positioned too and would take the arrow's pointer.
      render={<SidebarMenuAction className="right-auto left-0 z-10" />}
      aria-label={props.label}
    >
      <ChevronRightIcon
        aria-hidden="true"
        className={cn(
          'transition-transform duration-row motion-reduce:transition-none',
          props.open && 'rotate-90',
        )}
      />
    </CollapsibleTrigger>
  )
}

export function SidebarMenuSub({ className, ...props }: ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="sidebar-menu-sub"
      className={cn('ml-md flex min-w-0 flex-col group-data-[collapsible=icon]:hidden', className)}
      {...props}
    />
  )
}

export function SidebarMenuSubItem({ className, ...props }: ComponentProps<'li'>) {
  return (
    <li
      data-slot="sidebar-menu-sub-item"
      className={cn('group/menu-sub-item relative', className)}
      {...props}
    />
  )
}

/** A place under another; `render` takes the route's link, as `SidebarMenuButton` does. */
export function SidebarMenuSubButton({
  render,
  room,
  className,
  ...props
}: useRender.ComponentProps<'a'> &
  ComponentProps<'a'> &
  Pick<VariantProps<typeof menuButton>, 'room'>) {
  return useRender({
    defaultTagName: 'a',
    props: mergeProps<'a'>(
      {
        className: cn(
          menuButton({ room }),
          'h-row-dense',
          '[&:has(+[data-sidebar=menu-action])]:pr-8 pointer-coarse:[&:has(+[data-sidebar=menu-action])]:pr-11',
          className,
        ),
      },
      props,
    ),
    render,
    state: { slot: 'sidebar-menu-sub-button' },
  })
}
