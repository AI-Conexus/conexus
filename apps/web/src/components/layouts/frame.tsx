import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ConexusWordmark } from '../../brand/mark.tsx'
import { cn } from '../../platform/cn.ts'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarProvider,
} from '../ui/sidebar.tsx'
import { HubSheet, opensWide } from './hub-layout.tsx'

/** The centred column under the arriving wordmark, for the pages without a session. */
export function Column({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas p-lg pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="flex w-full max-w-column flex-col items-center gap-xl">
        <ConexusWordmark arrive />
        {children}
      </div>
    </main>
  )
}

/**
 * The frame of the Central until it moves to `HubLayout` (U3): the list (`header`,
 * `nav` and `footer`), open until the person collapses it by its edge to icons; `compact` means the
 * page fills the rest of the screen edge to edge. On a phone it is a drawer under a top line naming
 * the place (design V56).
 */
export function Frame(props: {
  header: ReactNode
  nav: ReactNode
  footer?: ReactNode
  /** Words for what waits in the drawer, shown as a dot on the phone's menu button (the unread notifications). */
  menuNote?: string
  compact: boolean
  children: ReactNode
}) {
  const { t } = useTranslation('common')
  const [open, setOpen] = useState(opensWide)
  const { compact } = props
  return (
    <SidebarProvider open={open} onOpenChange={setOpen} className={cn(compact && 'h-dvh')}>
      <Sidebar label={t('frame.navigation')} edge>
        <SidebarHeader>{props.header}</SidebarHeader>
        <SidebarContent>{props.nav}</SidebarContent>
        {props.footer && <SidebarFooter>{props.footer}</SidebarFooter>}
      </Sidebar>
      <HubSheet menuNote={props.menuNote} compact={compact}>
        {props.children}
      </HubSheet>
    </SidebarProvider>
  )
}
