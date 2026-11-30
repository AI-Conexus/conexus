// In the app: src/router.tsx
import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  redirect,
  useMatchRoute,
} from '@tanstack/react-router'
import { ClipboardList, LayoutDashboard } from 'lucide-react'
import { z } from 'zod'
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import { TICKET_STATUSES } from '@/data/tickets'
import { TicketScreen } from '@/routes/chamado'
import { TicketsScreen } from '@/routes/chamados'
import { NewTicketScreen } from '@/routes/novo-chamado'

const SECTIONS = [
  { to: '/chamados', label: 'Chamados', icon: ClipboardList },
  { to: '/painel', label: 'Painel', icon: LayoutDashboard },
] as const

function Shell() {
  const matchRoute = useMatchRoute()
  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarHeader className="px-4 py-3 text-sm font-semibold">Manutenção predial</SidebarHeader>
        <SidebarContent>
          <SidebarMenu className="px-2">
            {SECTIONS.map((section) => (
              <SidebarMenuItem key={section.to}>
                <SidebarMenuButton
                  render={<Link to={section.to} />}
                  isActive={Boolean(matchRoute({ to: section.to, fuzzy: true }))}
                >
                  <section.icon />
                  <span>{section.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarContent>
      </Sidebar>
      <SidebarInset>
        <header className="flex h-12 items-center border-b px-4 md:hidden">
          <SidebarTrigger />
        </header>
        <div className="mx-auto w-full max-w-6xl p-6">
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}

const rootRoute = createRootRoute({ component: Shell })

// The app opens on the screen that answers what the person came to do.
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/chamados' })
  },
})

// Filters live in the URL, checked where the route is declared, so a reload and a link keep them.
const ticketsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/chamados',
  validateSearch: z.object({ status: z.enum(TICKET_STATUSES).optional(), q: z.string().optional() }),
  component: TicketsScreen,
})

const newTicketRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/chamados/novo',
  component: NewTicketScreen,
})

const ticketRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/chamados/$id',
  component: TicketScreen,
})

// A screen with charts loads its code on first visit, so the first screen never carries recharts.
const dashboardRoute = createRoute({ getParentRoute: () => rootRoute, path: '/painel' }).lazy(() =>
  import('@/routes/painel.lazy').then((module) => module.dashboardLazyRoute),
)

export const router = createRouter({
  routeTree: rootRoute.addChildren([
    indexRoute,
    ticketsRoute,
    newTicketRoute,
    ticketRoute,
    dashboardRoute,
  ]),
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
