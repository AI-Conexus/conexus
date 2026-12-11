import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import type { VariantProps } from 'class-variance-authority'
import { cva } from 'class-variance-authority'
import type { ComponentProps, ReactNode } from 'react'
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../platform/cn.ts'
import { useIsMobile } from '../../platform/use-mobile.ts'
import { Input } from './input.tsx'
import { Sheet, SheetContent } from './sheet.tsx'
import { Skeleton } from './skeleton.tsx'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip.tsx'

// Copied from shadcn's base-nova `sidebar` (CLI 4.22.1), keeping the parts the frames use. Its
// widths are the brand's container tokens instead of a `style` attribute (design V17); it keeps no
// cookie, the frame decides when it opens; the phone drawer is the brand's `sheet` (V56); its
// places are `nav-item` with 18px icons (V34); a place's colour answers the pointer in the row's
// time, and the width moves in `duration-move` (V26). The wrapper paints the frame: the canvas in the
// light theme, graphite in the dark (V19).

const SHORTCUT = 'b'

/** A key pressed in a field the person types in belongs to the field (design V26). */
function typing(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.closest('input, textarea') !== null)
  )
}

type SidebarContextValue = {
  state: 'expanded' | 'collapsed'
  open: boolean
  setOpen: (open: boolean) => void
  openMobile: boolean
  setOpenMobile: (open: boolean) => void
  isMobile: boolean
  toggleSidebar: () => void
}

const SidebarContext = createContext<SidebarContextValue | null>(null)

export function useSidebar(): SidebarContextValue {
  const context = useContext(SidebarContext)
  if (!context) throw new Error('useSidebar must be used within a SidebarProvider.')
  return context
}

export function SidebarProvider({
  open,
  onOpenChange,
  className,
  children,
  ...props
}: ComponentProps<'div'> & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const isMobile = useIsMobile()
  const [openMobile, setOpenMobile] = useState(false)

  const toggleSidebar = useCallback(() => {
    if (isMobile) setOpenMobile((value) => !value)
    else onOpenChange(!open)
  }, [isMobile, open, onOpenChange])

  // Ctrl+B or Cmd+B opens and closes the sidebar, as shadcn's does, except from a text field.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === SHORTCUT && (event.metaKey || event.ctrlKey) && !typing(event.target)) {
        event.preventDefault()
        toggleSidebar()
      }
    }
    globalThis.addEventListener('keydown', onKeyDown)
    return () => globalThis.removeEventListener('keydown', onKeyDown)
  }, [toggleSidebar])

  const value = useMemo<SidebarContextValue>(
    () => ({
      state: open ? 'expanded' : 'collapsed',
      open,
      setOpen: onOpenChange,
      isMobile,
      openMobile,
      setOpenMobile,
      toggleSidebar,
    }),
    [open, onOpenChange, isMobile, openMobile, toggleSidebar],
  )

  return (
    <SidebarContext.Provider value={value}>
      <div
        data-slot="sidebar-wrapper"
        className={cn('group/sidebar-wrapper flex min-h-dvh w-full bg-frame', className)}
        {...props}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  )
}

/** The rail's two ends: the places at the top, the account and what sits above it at the foot. */
export type RailContent = { top: ReactNode; foot: ReactNode }

function RailColumn({ rail, steps = false }: { rail: RailContent; steps?: boolean }) {
  return (
    <div
      data-slot="sidebar-rail-column"
      className={cn(
        steps && 'drawer-steps',
        'flex w-sidebar-icon shrink-0 flex-col items-center gap-xs border-r border-line p-sm',
      )}
    >
      {rail.top}
      <div className="mt-auto flex flex-col items-center gap-xs">{rail.foot}</div>
    </div>
  )
}

/**
 * The sidebar (web W30): from 768px the rail beside the area's panel, both fixed on the frame, and
 * only the rail once closed; on a phone the two go together into the drawer, whose groups enter in
 * steps. A sidebar with a `rail` and no `children` has no panel. A sidebar with no `rail` is the
 * list alone, which closes to icons. `edge` draws the thin edge that opens and closes it, for the
 * frames that have no mark yet.
 */
export function Sidebar({
  label,
  rail,
  edge = false,
  children,
}: {
  label: string
  rail?: RailContent
  edge?: boolean
  children?: ReactNode
}) {
  const { isMobile, state, openMobile, setOpenMobile } = useSidebar()
  if (isMobile) {
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile}>
        <SheetContent
          title={label}
          titleClassName="sr-only"
          closeClassName="relative inset-auto order-first mt-sm mr-md self-end"
          data-sidebar="sidebar"
          data-mobile="true"
          className="frame-ground w-full max-w-drawer gap-0 p-0"
        >
          <div className="flex min-h-0 flex-1">
            {rail && <RailColumn rail={rail} steps />}
            {children !== undefined && (
              <div className="drawer-steps flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <div
      className="group peer hidden md:block"
      data-state={state}
      data-collapsible={state === 'collapsed' ? 'icon' : ''}
      data-slot="sidebar"
    >
      {/* Holds the sidebar's width in the page, under the fixed column. */}
      <div
        data-slot="sidebar-gap"
        className="relative w-sidebar group-data-[collapsible=icon]:w-sidebar-icon"
      />
      <nav
        aria-label={label}
        data-slot="sidebar-container"
        className={cn(
          'fixed inset-y-0 left-0 z-10 hidden h-dvh w-sidebar text-text transition-[width] duration-move ease-enter motion-reduce:transition-none group-data-[collapsible=icon]:w-sidebar-icon md:flex',
          !edge && 'overflow-hidden',
        )}
      >
        {rail && <RailColumn rail={rail} />}
        {children !== undefined && (
          <div
            data-sidebar="sidebar"
            className={cn(
              'flex min-w-0 flex-1 flex-col',
              rail && 'w-list flex-none group-data-[collapsible=icon]:hidden',
            )}
          >
            {children}
          </div>
        )}
        {edge && <SidebarRail />}
      </nav>
    </div>
  )
}

/** The thin edge beside the sidebar that opens and closes it with the mouse. */
function SidebarRail() {
  const { t } = useTranslation('common')
  const { toggleSidebar, open } = useSidebar()
  const label = open ? t('sidebar.collapse') : t('sidebar.expand')
  return (
    <button
      type="button"
      data-sidebar="rail"
      aria-label={label}
      title={label}
      tabIndex={-1}
      onClick={toggleSidebar}
      className="absolute inset-y-0 -right-1.5 z-20 hidden w-3 cursor-w-resize after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] hover:after:bg-line group-data-[collapsible=icon]:cursor-e-resize md:flex"
    />
  )
}

/** The sheet: from 768px it is inset in the frame (design V19). */
export function SidebarInset({ className, ...props }: ComponentProps<'main'>) {
  return (
    <main
      data-slot="sidebar-inset"
      className={cn(
        'relative flex w-full min-w-0 flex-1 flex-col bg-surface md:m-sm md:ml-0 md:overflow-clip md:rounded-card md:shadow-ring',
        className,
      )}
      {...props}
    />
  )
}

export function SidebarInput({ className, ...props }: ComponentProps<typeof Input>) {
  return <Input data-slot="sidebar-input" className={cn('h-control', className)} {...props} />
}

export function SidebarHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-header"
      className={cn('flex flex-col gap-sm p-sm', className)}
      {...props}
    />
  )
}

export function SidebarFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-footer"
      className={cn('flex flex-col gap-sm p-sm', className)}
      {...props}
    />
  )
}

export function SidebarContent({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-content"
      className={cn(
        'flex min-h-0 flex-1 flex-col overflow-auto group-data-[collapsible=icon]:overflow-hidden',
        className,
      )}
      {...props}
    />
  )
}

export function SidebarGroup({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-group"
      className={cn('relative flex w-full min-w-0 flex-col p-sm', className)}
      {...props}
    />
  )
}

export function SidebarGroupLabel({ className, ...props }: ComponentProps<'h2'>) {
  return (
    <h2
      data-slot="sidebar-group-label"
      className={cn(
        'flex min-h-row shrink-0 items-center px-sm py-xs text-eyebrow text-text-2 group-data-[collapsible=icon]:hidden',
        className,
      )}
      {...props}
    />
  )
}

export function SidebarMenu({ className, ...props }: ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="sidebar-menu"
      className={cn('flex w-full min-w-0 flex-col gap-xs', className)}
      {...props}
    />
  )
}

export function SidebarMenuItem({ className, ...props }: ComponentProps<'li'>) {
  return (
    <li
      data-slot="sidebar-menu-item"
      className={cn('group/menu-item relative', className)}
      {...props}
    />
  )
}

// The router marks the current place `data-status="active"`: a lighter fill and its icon in ipê
// (design V5); a menu marks its open trigger.
const menuButton = cva(
  'peer/menu-button flex w-full items-center gap-sm overflow-hidden rounded-control px-sm text-left font-body text-label text-text-2 relative transition-colors duration-row hover:bg-surface-3 hover:text-text data-popup-open:bg-surface-4 data-[status=active]:frame-current data-[status=active]:text-text data-[status=active]:[&_svg]:text-accent-text dark:data-[status=active]:[&_svg]:text-accent-to group-data-[collapsible=icon]:size-row! group-data-[collapsible=icon]:pointer-coarse:size-11! group-data-[collapsible=icon]:p-sm! [&_svg]:size-[18px] [&_svg]:shrink-0 [&>span:last-child]:truncate',
  {
    variants: {
      size: {
        default: 'h-row pointer-coarse:h-11',
        lg: 'h-12 group-data-[collapsible=icon]:p-0!',
      },
    },
    defaultVariants: { size: 'default' },
  },
)

/** A place or a trigger in the sidebar; closed to icons, its label becomes a tooltip. */
export function SidebarMenuButton({
  render,
  size,
  tooltip,
  className,
  ...props
}: useRender.ComponentProps<'button'> &
  ComponentProps<'button'> & { tooltip?: string } & VariantProps<typeof menuButton>) {
  const { isMobile, state } = useSidebar()
  const button = useRender({
    defaultTagName: 'button',
    props: mergeProps<'button'>({ className: cn(menuButton({ size }), className) }, props),
    render: tooltip === undefined ? render : <TooltipTrigger render={render} />,
    state: { slot: 'sidebar-menu-button', size },
  })
  if (tooltip === undefined) return button
  return (
    <Tooltip>
      {button}
      <TooltipContent side="right" hidden={state !== 'collapsed' || isMobile}>
        {tooltip}
      </TooltipContent>
    </Tooltip>
  )
}

/** A place still loading: a line of skeleton the width of a short name (web W17). */
export function SidebarMenuSkeleton() {
  return (
    <div
      data-slot="sidebar-menu-skeleton"
      className="flex h-row pointer-coarse:h-11 items-center px-sm"
    >
      <Skeleton className="h-4 w-3/4" />
    </div>
  )
}
