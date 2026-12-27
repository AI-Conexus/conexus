import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import { ChevronRightIcon, EllipsisIcon } from 'lucide-react'
import type { ComponentProps, ReactElement } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../platform/cn.ts'
import { Button, touchArea } from './button.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from './dropdown-menu.tsx'

// Copied from shadcn's base-nova `breadcrumb` (`shadcn add breadcrumb`), painted with brand tokens;
// its ellipsis opens a menu of the steps it stands for.
export function Breadcrumb(props: ComponentProps<'nav'>) {
  const { t } = useTranslation('common')
  return <nav aria-label={t('breadcrumb.label')} data-slot="breadcrumb" {...props} />
}

export function BreadcrumbList({ className, ...props }: ComponentProps<'ol'>) {
  return (
    <ol
      data-slot="breadcrumb-list"
      className={cn(
        'flex flex-wrap items-center gap-xs text-label text-text-2 max-md:gap-0.5',
        className,
      )}
      {...props}
    />
  )
}

export function BreadcrumbItem({ className, ...props }: ComponentProps<'li'>) {
  return (
    <li
      data-slot="breadcrumb-item"
      className={cn('inline-flex min-w-0 items-center gap-xs max-md:gap-0.5', className)}
      {...props}
    />
  )
}

export function BreadcrumbLink({ className, render, ...props }: useRender.ComponentProps<'a'>) {
  return useRender({
    defaultTagName: 'a',
    props: mergeProps<'a'>(
      {
        className: cn(
          touchArea,
          'inline-flex h-control-sm items-center rounded-control px-sm font-medium transition-colors duration-row hover:bg-surface-3 hover:text-text max-md:px-xs',
          className,
        ),
      },
      props,
    ),
    render,
    state: { slot: 'breadcrumb-link' },
  })
}

/** The round way back to the step above, before the steps. */
export function BreadcrumbBack({
  render,
  ...props
}: Omit<useRender.ComponentProps<'a'>, 'children'>) {
  const { t } = useTranslation('common')
  return useRender({
    defaultTagName: 'a',
    props: mergeProps<'a'>(
      {
        'aria-label': t('actions.back'),
        className: `${touchArea} grid size-control shrink-0 place-items-center rounded-pill bg-surface-3 transition-colors duration-row hover:bg-surface-4 hover:text-text`,
      },
      props,
    ),
    render,
    state: { slot: 'breadcrumb-back' },
  })
}

export function BreadcrumbPage({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      data-slot="breadcrumb-page"
      aria-current="page"
      className={cn('wrap-anywhere text-text', className)}
      {...props}
    />
  )
}

/** "…" in place of some steps: it opens them in a menu. */
export function BreadcrumbEllipsis({ links }: { links: readonly ReactElement[] }) {
  const { t } = useTranslation('common')
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t('breadcrumb.more')}
        render={<Button variant="ghost" size="sm" />}
      >
        <EllipsisIcon aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {links.map((link) => (
          <DropdownMenuLinkItem key={link.key} render={link} />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function BreadcrumbSeparator({ className, ...props }: ComponentProps<'li'>) {
  return (
    <li
      data-slot="breadcrumb-separator"
      role="presentation"
      aria-hidden="true"
      className={cn('[&>svg]:size-3.5', className)}
      {...props}
    >
      <ChevronRightIcon />
    </li>
  )
}
