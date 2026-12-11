import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import { PanelLeftCloseIcon, PanelLeftOpenIcon } from 'lucide-react'
import type { MouseEvent, ReactElement, ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { cn } from '../../platform/cn.ts'
import { useSidebar } from './sidebar.tsx'

// The top of the sidebar's rail, beside `sidebar.tsx`, whose length the lint caps: the mark and its
// collapse button (Mastra's `Sidebar.Header`: open, the toggle beside the logo; collapsed, the
// toggle in the logo's cell, shown on the group's hover and on `focus-visible`) and the sections with
// the current place's marker (design V26).

function BrandToggle(props: {
  sidebar: string
  className: string
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void
}) {
  const { t } = useTranslation('common')
  const { open, toggleSidebar } = useSidebar()
  return (
    <button
      type="button"
      data-sidebar={props.sidebar}
      aria-label={open ? t('frame.collapsePanel') : t('frame.expandPanel')}
      aria-keyshortcuts="Control+B"
      title={t('frame.collapseShortcut')}
      onClick={props.onClick ?? toggleSidebar}
      className={cn(
        'size-11 place-items-center rounded-control text-text-2 transition-[opacity,background-color,color] duration-row ease-enter hover:text-text [&_svg]:size-[18px]',
        props.className,
      )}
    >
      {open ? <PanelLeftCloseIcon aria-hidden="true" /> : <PanelLeftOpenIcon aria-hidden="true" />}
    </button>
  )
}

/**
 * The collapse button beside the mark, at the right of the open panel's top line, on a fine pointer
 * (on touch the rail's own button below the mark serves). Not in the phone's drawer. It leaves with
 * the panel, so the focus it held goes to "Expandir o painel" in the mark's place (design V30).
 */
export function PanelCollapse() {
  const { open, isMobile, toggleSidebar } = useSidebar()
  if (isMobile || !open) return null
  function collapse(event: MouseEvent<HTMLButtonElement>) {
    const sidebar = event.currentTarget.closest('[data-slot="sidebar-container"]')
    flushSync(toggleSidebar)
    sidebar?.querySelector<HTMLElement>('[data-slot="sidebar-brand"] button')?.focus()
  }
  return (
    <BrandToggle
      sidebar="toggle"
      className="grid shrink-0 hover:bg-surface-3 pointer-coarse:hidden"
      onClick={collapse}
    />
  )
}

/**
 * The mark at the rail's top: `render` is the link to Início, `children` the mark; a click on it
 * always goes to Início while the panel is open. With a panel (`collapsible`) that is collapsed, on a
 * fine pointer the expand button takes the mark's place while the pointer is within the mark and the
 * 12px above it, or while the button has the keyboard's focus (Mastra's collapsed header). On touch
 * from 768px the button stays visible below the mark, open or collapsed (web W30). The phone's drawer
 * has neither.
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
  const { isMobile, open } = useSidebar()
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
  return (
    <>
      <div
        data-slot="sidebar-brand"
        className="group/brand relative -mx-sm -mt-3 grid place-items-center self-stretch pt-3 pb-1"
      >
        {link}
        {swaps && (
          <BrandToggle
            sidebar="toggle"
            className="pointer-events-none absolute inset-x-0 top-3 mx-auto grid bg-text/7 opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100 pointer-coarse:hidden md:pointer-fine:group-hover/brand:pointer-events-auto md:pointer-fine:group-hover/brand:opacity-100"
          />
        )}
      </div>
      {toggles && (
        <BrandToggle
          sidebar="touch-toggle"
          className="hidden hover:bg-surface-3 pointer-coarse:grid"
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
    <div data-slot="sidebar-sections" className="rail-sections">
      {children}
      <span aria-hidden="true" data-slot="sidebar-marker" />
    </div>
  )
}
