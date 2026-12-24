import { useMatches, useRouter } from '@tanstack/react-router'
import { MenuIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { ConexusWordmark } from '../../brand/mark.tsx'
import { cn } from '../../platform/cn.ts'
import type { AppSidebarProps } from '../app-sidebar.tsx'
import { AppSidebar } from '../app-sidebar.tsx'
import type { PaletteGroup } from '../palette.tsx'
import { Palette } from '../palette.tsx'
import { touchArea } from '../ui/button.tsx'
import { SidebarInset, SidebarProvider, useSidebar } from '../ui/sidebar.tsx'

const PALETTE_SHORTCUT = 'k'

/** A page's margin inside the sheet. */
const MARGIN = 'px-lg py-xl md:p-xl'

/** No frame; a frame whose content has a margin; a frame that fills the sheet edge to edge. */
const InFrame = createContext<'NONE' | 'PADDED' | 'BARE'>('NONE')

/** Whether a page is drawn inside a frame, so its waits and failures stay in the content area. */
export function useInFrame(): boolean {
  return useContext(InFrame) !== 'NONE'
}

/** The margin a page's wait or failure draws itself, inside a sheet that has none. */
export function useMissingMargin(): string | undefined {
  return useContext(InFrame) === 'BARE' ? MARGIN : undefined
}

/** For a page of an edge-to-edge sheet that draws its own margin, so nothing inside adds a second. */
export function OwnMargin({ children }: { children: ReactNode }) {
  return <InFrame.Provider value="PADDED">{children}</InFrame.Provider>
}

const PhoneSlot = createContext<HTMLElement | null | undefined>(undefined)

/**
 * What a page puts in the phone's top line, after the mark: the page names its own controls and the
 * frame lends the room (`ui/` imports no subject). Without a frame it draws in place. Lay out the
 * content with `order-*`: several pieces share the line.
 */
export function PhoneTopContent({ children }: { children: ReactNode }) {
  const slot = useContext(PhoneSlot)
  if (slot === undefined) return children
  return slot === null ? null : createPortal(children, slot)
}

/** The phone top line's button that opens the drawer; what waits there is a dot and words in its name. */
function DrawerButton(props: { label: string; note?: string }) {
  const { toggleSidebar } = useSidebar()
  return (
    <button
      type="button"
      data-sidebar="trigger"
      aria-label={props.note === undefined ? props.label : `${props.label}, ${props.note}`}
      onClick={toggleSidebar}
      className={cn(
        touchArea,
        'relative inline-flex size-control shrink-0 items-center justify-center rounded-control text-text-2 hover:bg-surface-3 hover:text-text [&_svg]:size-3.5',
      )}
    >
      <MenuIcon aria-hidden="true" />
      {props.note !== undefined && (
        <span
          data-slot="sidebar-trigger-dot"
          aria-hidden="true"
          className="absolute top-1 right-1 size-2 rounded-pill bg-danger"
        />
      )}
    </button>
  )
}

/**
 * The phone's top line: the button that opens the drawer, the mark and the current place (V56), its
 * route's `staticData.place`, or the section's label for a section of Configurações.
 */
function PhoneTop(props: { slot: (element: HTMLElement | null) => void; menuNote?: string }) {
  const { t } = useTranslation('common')
  const place = useMatches({
    select: (matches) => {
      const shown = matches.at(-1)?.staticData
      return shown?.place ?? shown?.section?.label
    },
  })
  return (
    <header className="flex min-h-[calc(3.25rem+env(safe-area-inset-top))] items-center gap-sm border-b border-line bg-canvas px-md pt-[env(safe-area-inset-top)] md:hidden">
      <DrawerButton label={t('frame.openNavigation')} note={props.menuNote} />
      <span className="max-[22rem]:hidden">
        <ConexusWordmark word="md" />
      </span>
      <div
        ref={props.slot}
        className="peer flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-sm gap-y-xs py-xs empty:hidden"
      />
      {place !== undefined && <p className="truncate text-text-2 peer-not-empty:hidden">{place}</p>}
    </header>
  )
}

/**
 * Following a link in the drawer closes it (V56): every navigation closes the drawer once it resolves, except the list's own controls (the search, the filter and the tabs), which say `keepDrawer` in the navigation's state. The
 * page's first load has no location to come from, and a drawer opened while it resolves stays open.
 */
function CloseOnNavigation() {
  const { setOpenMobile } = useSidebar()
  const router = useRouter()
  useEffect(
    () =>
      router.subscribe('onResolved', ({ fromLocation, toLocation }) => {
        if (fromLocation !== undefined && toLocation.state.keepDrawer !== true) setOpenMobile(false)
      }),
    [router, setOpenMobile],
  )
  return null
}

// Below Tailwind's `lg` the sidebar opens as its icon rail, so a 768 to 1023px page keeps its width
// (founder, 2026-11-02); the person can still expand it, and from 1024px it opens as before.
function opensWide(): boolean {
  return !globalThis.matchMedia('(max-width: 1023px)').matches
}

/**
 * The sheet beside the sidebar: the phone's top line, then the page, which knows it is in a frame;
 * `compact` means the page fills the rest of the screen edge to edge, for a Projeto's two regions
 * and a lake table's rows.
 */
function HubSheet(props: { menuNote?: string; compact: boolean; children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  return (
    <>
      <CloseOnNavigation />
      <SidebarInset>
        <PhoneTop slot={setSlot} menuNote={props.menuNote} />
        <PhoneSlot.Provider value={slot}>
          <InFrame.Provider value={props.compact ? 'BARE' : 'PADDED'}>
            <div className={cn('flex min-w-0 flex-1 flex-col', props.compact ? 'min-h-0' : MARGIN)}>
              {props.children}
            </div>
          </InFrame.Provider>
        </PhoneSlot.Provider>
      </SidebarInset>
    </>
  )
}

export type HubLayoutProps = AppSidebarProps & {
  /** Words for what waits in the drawer, shown as a dot on the phone's menu button. */
  menuNote?: string
  /**
   * The palette, held by the layout route so that what it reads waits for `open`; Ctrl K or Cmd K
   * and "Buscar" open it.
   */
  search: { open: boolean; onOpenChange: (open: boolean) => void; groups: readonly PaletteGroup[] }
  /** The page fills the rest of the screen edge to edge, for a Projeto's two regions. */
  compact: boolean
  children: ReactNode
}

/**
 * The d2 shell, the frame of every page with a session (web W30): the rail opened by the Conexus
 * mark and the area's panel beside it, open until the person collapses it to the rail; a page with
 * no panel has the rail alone. On a phone the two are a drawer under a top line naming the place
 * (design V56).
 */
export function HubLayout({ menuNote, compact, search, children, ...sidebar }: HubLayoutProps) {
  const [open, setOpen] = useState(opensWide)
  const { onOpenChange } = search
  const openSearch = useCallback(() => onOpenChange(true), [onOpenChange])
  // Ctrl K or Cmd K opens the palette from anywhere, as shadcn's Ctrl B opens the sidebar.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === PALETTE_SHORTCUT && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        openSearch()
      }
    }
    globalThis.addEventListener('keydown', onKeyDown)
    return () => globalThis.removeEventListener('keydown', onKeyDown)
  }, [openSearch])
  const panelled = sidebar.panel !== undefined
  const change = useCallback(
    (next: boolean) => {
      if (panelled) setOpen(next)
    },
    [panelled],
  )
  return (
    <SidebarProvider
      open={panelled && open}
      onOpenChange={change}
      className={cn(compact && 'h-dvh')}
    >
      <AppSidebar {...sidebar} onSearch={openSearch} />
      <HubSheet menuNote={menuNote} compact={compact}>
        {children}
      </HubSheet>
      <Palette open={search.open} onOpenChange={onOpenChange} groups={search.groups} />
    </SidebarProvider>
  )
}
