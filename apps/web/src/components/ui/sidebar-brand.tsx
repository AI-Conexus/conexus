import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import { PanelLeftCloseIcon, PanelLeftOpenIcon } from 'lucide-react'
import type { MouseEvent, ReactElement, ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { cn } from '../../platform/cn.ts'
import { useSidebar } from './sidebar.tsx'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip.tsx'

// The top of the sidebar's rail, beside `sidebar.tsx`, whose length the lint caps: the mark and its
// collapse button, and the sections with the current place's marker (design V26). Open, a click on
// the mark goes to Início and the button waits beside it, at the end of the panel's top line,
// shown by the pointer near or the keyboard on it; collapsed, the button takes the mark's place
// (the approved choice M A, as adjusted by the founder on 2026-12-11).

function ToggleChip(props: {
  className: string
  sidebar: string
  label: string
  open: boolean
  onClick: (event: MouseEvent<HTMLButtonElement>) => void
}) {
  const { t } = useTranslation('common')
  return (
    <Tooltip>
      <TooltipTrigger
        render={<button type="button" />}
        data-sidebar={props.sidebar}
        aria-label={props.label}
        aria-keyshortcuts="Control+B"
        onClick={props.onClick}
        className={cn(
          'size-11 place-items-center rounded-control text-text-2 transition-[opacity,background-color,color] duration-row ease-enter hover:text-text [&_svg]:size-[18px]',
          props.className,
        )}
      >
        {props.open ? (
          <PanelLeftCloseIcon aria-hidden="true" />
        ) : (
          <PanelLeftOpenIcon aria-hidden="true" />
        )}
      </TooltipTrigger>
      <TooltipContent side="right" className="flex items-center gap-sm">
        {props.label}
        <kbd className="font-mono text-fact opacity-70">{t('frame.collapseShortcut')}</kbd>
      </TooltipContent>
    </Tooltip>
  )
}

/** Runs the toggle and leaves the focus on the element `selector` finds in the sidebar afterwards. */
function toggleKeepingFocus(button: HTMLElement, toggle: () => void, selector: string) {
  const sidebar = button.closest('[data-slot="sidebar-container"]')
  flushSync(toggle)
  sidebar?.querySelector<HTMLElement>(selector)?.focus()
}

/**
 * The collapse button of an open panel, at the end of its top line: hidden at rest, shown by the
 * pointer on the line or near the mark, and by the keyboard on it. On a fine pointer only (on touch
 * the rail's own button below the mark serves); not in the phone's drawer. It leaves with the
 * panel, so the focus it held goes to "Expandir o painel" in the mark's place (design V30).
 */
export function PanelCollapse() {
  const { t } = useTranslation('common')
  const { open, isMobile, toggleSidebar } = useSidebar()
  if (isMobile || !open) return null
  return (
    <ToggleChip
      sidebar="toggle"
      open
      label={t('frame.collapsePanel')}
      className="grid shrink-0 opacity-0 hover:bg-surface-3 focus-visible:opacity-100 group-hover/head:opacity-100 group-has-[[data-slot=sidebar-brand]:hover]:opacity-100 pointer-coarse:hidden"
      onClick={(event) =>
        toggleKeepingFocus(
          event.currentTarget,
          toggleSidebar,
          '[data-slot="sidebar-brand"] [data-sidebar="toggle"]',
        )
      }
    />
  )
}

/**
 * The mark at the rail's top: `render` is the link to Início, `children` the mark; a click on it
 * goes to Início while the panel is open. With a panel (`collapsible`) that is collapsed, on a fine
 * pointer the expand button takes the mark's place while the pointer is within the mark and the
 * 12px above it, or while the button has the keyboard's focus; expanding leaves the focus on the
 * mark (design V30). On touch from 768px the button stays visible below the mark, open or
 * collapsed (web W30). The phone's drawer has neither.
 */
export function SidebarBrand({
  render,
  children,
  collapsible,
}: {
  render: ReactElement
  children: ReactNode
  collapsible: boolean
}) {
  const { t } = useTranslation('common')
  const { isMobile, open, toggleSidebar } = useSidebar()
  const toggles = collapsible && !isMobile
  const swaps = toggles && !open
  const link = useRender({
    defaultTagName: 'a',
    render,
    props: mergeProps<'a'>(
      {
        'aria-label': t('frame.brandHome'),
        className: cn(
          'grid size-11 place-items-center rounded-control transition-[opacity,background-color] duration-row ease-enter hover:bg-surface-3',
          swaps &&
            'md:pointer-fine:group-hover/brand:not-focus-visible:opacity-0 md:pointer-fine:group-has-[[data-sidebar=toggle]:focus-visible]/brand:opacity-0',
        ),
      },
      { children },
    ),
  })
  const label = open ? t('frame.collapsePanel') : t('frame.expandPanel')
  return (
    <>
      <div
        data-slot="sidebar-brand"
        className="group/brand relative -mx-sm -mt-3 grid place-items-center self-stretch pt-3 pb-1"
      >
        {link}
        {swaps && (
          <ToggleChip
            sidebar="toggle"
            open={false}
            label={label}
            className="pointer-events-none absolute inset-x-0 top-3 mx-auto grid bg-text/7 opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100 pointer-coarse:hidden md:pointer-fine:group-hover/brand:pointer-events-auto md:pointer-fine:group-hover/brand:opacity-100"
            onClick={(event) =>
              toggleKeepingFocus(
                event.currentTarget,
                toggleSidebar,
                '[data-slot="sidebar-brand"] a',
              )
            }
          />
        )}
      </div>
      {toggles && (
        <ToggleChip
          sidebar="touch-toggle"
          open={open}
          label={label}
          className="hidden hover:bg-surface-3 pointer-coarse:grid"
          onClick={toggleSidebar}
        />
      )}
    </>
  )
}

/**
 * The rail's sections, with one marker on the current one (design V26): the marker slides by its
 * `top` and `bottom` on the two springs to the place of the item with `aria-current`, which the
 * stylesheet reads from the item's order (`rail-sections`, `brand/motion.css`), so nothing is
 * measured.
 */
export function SidebarSections({ children }: { children: ReactNode }) {
  return (
    <div data-slot="sidebar-sections" className="rail-sections mt-sm">
      {children}
      <span aria-hidden="true" data-slot="sidebar-marker" />
    </div>
  )
}
