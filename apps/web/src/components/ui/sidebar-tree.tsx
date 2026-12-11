import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import type { ComponentProps } from 'react'
import { cn } from '../../platform/cn.ts'
import { menuButton } from './sidebar.tsx'

// The branches of a tree in the sidebar, copied from shadcn's base-nova `sidebar` with its tokens
// changed as there: an item's second control, and the list under an item.

/** The button before an action looks for this to keep its text clear of it. */
const ACTION_MARK = { 'data-sidebar': 'menu-action' }

/** A second control of an item, at its end: it does not follow the item's link. */
export function SidebarMenuAction({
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
          'absolute top-0 right-0 flex h-row w-8 items-center justify-center rounded-control text-text-2 transition-colors duration-row hover:bg-surface-4 hover:text-text pointer-coarse:h-11 pointer-coarse:w-11 group-data-[collapsible=icon]:hidden [&_svg]:size-4 [&_svg]:shrink-0',
          className,
        ),
      },
      props,
    ),
    render,
    state: { slot: 'sidebar-menu-action' },
  })
}

export function SidebarMenuSub({ className, ...props }: ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="sidebar-menu-sub"
      className={cn(
        'ml-md flex min-w-0 flex-col gap-xs border-l border-line pl-xs group-data-[collapsible=icon]:hidden',
        className,
      )}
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
  className,
  ...props
}: useRender.ComponentProps<'a'> & ComponentProps<'a'>) {
  return useRender({
    defaultTagName: 'a',
    props: mergeProps<'a'>(
      {
        className: cn(
          menuButton(),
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
