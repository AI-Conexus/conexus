import type { LucideIcon } from 'lucide-react'
import { ChevronsUpDownIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../platform/cn.ts'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from './ui/dropdown-menu.tsx'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from './ui/sidebar.tsx'

type Face = { plate: ReactNode; title: ReactNode; compact?: boolean }

/** The `ink` plate and the title, with nothing to press; with `compact` the title is only read. */
export function TeamSwitcherHead({ plate, title, compact = false }: Face) {
  return (
    <>
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-control bg-ink font-display text-label text-on-ink"
      >
        {plate}
      </span>
      <span className={cn(compact ? 'sr-only' : 'grid min-w-0 flex-1 text-left')}>
        <span className="truncate font-display text-title text-text">{title}</span>
      </span>
    </>
  )
}

/**
 * The face of every switcher, a button: the `ink` plate and the title; with `compact`, the plate
 * alone and the title visually hidden, for the 72px rail. A subject's own list takes it as its
 * trigger, as the Projeto's picker does.
 */
export function TeamSwitcherFace({
  plate,
  title,
  compact = false,
  className,
  ...props
}: Face & Omit<ComponentProps<'button'>, 'title'>) {
  if (compact) {
    return (
      <button
        type="button"
        className={cn(
          'grid size-11 place-items-center rounded-control transition-colors duration-row hover:bg-surface-3 data-popup-open:bg-surface-4',
          className,
        )}
        {...props}
      >
        <TeamSwitcherHead plate={plate} title={title} compact />
      </button>
    )
  }
  return (
    <SidebarMenuButton size="lg" className={cn('px-0', className)} {...props}>
      <TeamSwitcherHead plate={plate} title={title} />
      <ChevronsUpDownIcon aria-hidden="true" className="ml-auto" />
    </SidebarMenuButton>
  )
}

export type TeamSwitcherProps = {
  /** The accessible name, as "Trocar de empresa. Agora: <nome>". */
  label: string
  /** The plate shows the icon, or the name's initial. */
  current: { name: string; icon?: LucideIcon }
  heading: string
  /** The menu's entries, given by the subject; absent, the plate and the name with no button. */
  children?: ReactNode
}

/** The rail's switcher, under the mark: the compact face, opening a menu of `children` (web W30). */
export function TeamSwitcher({ label, current, heading, children }: TeamSwitcherProps) {
  const { isMobile } = useSidebar()
  const Icon = current.icon
  const plate =
    Icon === undefined ? current.name.trim().charAt(0).toUpperCase() : <Icon aria-hidden="true" />
  return (
    <SidebarMenu className="items-center">
      <SidebarMenuItem>
        {children === undefined ? (
          <div className="grid size-11 place-items-center">
            <TeamSwitcherHead plate={plate} title={current.name} compact />
          </div>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<TeamSwitcherFace plate={plate} title={current.name} compact />}
              aria-label={label}
            />
            <DropdownMenuContent align="start" side={isMobile ? 'bottom' : 'right'}>
              <DropdownMenuGroup>
                <DropdownMenuLabel>{heading}</DropdownMenuLabel>
                {children}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
