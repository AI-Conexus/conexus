import './platform/jitless.ts'
import './platform/i18n.ts'
import './brand/tokens.css'
import { CSPProvider } from '@base-ui/react/csp-provider'
import { QueryClientProvider } from '@tanstack/react-query'
import type { RouterHistory } from '@tanstack/react-router'
import { createRouter, RouterProvider, useRouter } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { SectionMeta } from './components/layouts/settings-index.tsx'
import { Failure, Loading, NotFound } from './components/states.tsx'
import { NoticeProvider } from './components/ui/notice.tsx'
import { sessionQuery } from './features/identity/api/queries.ts'
import { createCache } from './platform/cache.ts'
import { HubFailure, supportLineOf } from './platform/hub.ts'
import { applyChosenTheme } from './platform/theme.ts'
import { routeTree } from './routeTree.gen.ts'

// The router learns its routes and its static data, and the cache the `meta` a write may carry
// (web W12), by declaration merging, which needs interfaces.
declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: { keepCache?: true; before?: string | null }
  }
}
declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createConexus>['router']
  }
  interface StaticDataRouteOption {
    place?: string
    /** A section of Configurações' index, in its group and order (web W32). */
    section?: SectionMeta
    /** A step of the owner's first entry, which its frame shows as "Passo n de 3" (web W33). */
    step?: 1 | 2 | 3
    /** `fill`: the page fills the sheet edge to edge and lays out its own padding, as a table's rows do. */
    sheet?: 'fill'
  }
}
declare module '@tanstack/history' {
  /** What a navigation carries (TanStack Router `navigate({ state })`). */
  interface HistoryState {
    /** The list's own controls (search, filter, tabs) change the address and leave the phone's drawer open (design V56). */
    keepDrawer?: true
  }
}

function PageFailure({ error, reset }: { error: unknown; reset: () => void }) {
  const router = useRouter()
  return (
    <Failure
      code={error instanceof HubFailure ? error.code : 'INTERNAL_UNEXPECTED'}
      onRetry={() => void router.invalidate().then(reset)}
      support={supportLineOf(error)}
    />
  )
}

/** The router and its cache; a session that ends on any call lands on sign-in (web W15). */
export function createConexus(history?: RouterHistory) {
  const queryClient = createCache(async () => {
    // Every open read gets its own 401: the cache holds the server's answer first, so sign-in
    // does not read a "signed in" from before, and only the first 401 leaves the page; the ones
    // after it find the router already going to /login.
    queryClient.setQueryData(sessionQuery.queryKey, { state: 'SIGNED_OUT' })
    const here = router.latestLocation
    if (here.pathname !== '/login') {
      await router.navigate({
        to: '/login',
        search: { reason: 'session-ended', redirect: here.href },
      })
    }
    queryClient.clear()
  })
  const router = createRouter({
    routeTree,
    context: { queryClient },
    ...(history ? { history } : {}),
    defaultPendingComponent: Loading,
    defaultErrorComponent: PageFailure,
    defaultNotFoundComponent: () => <NotFound />,
    defaultPendingMs: 150,
    defaultPendingMinMs: 400,
    defaultPreload: 'intent',
    // The cache owns freshness (web W12): the click after a preload runs the loader again.
    defaultPreloadStaleTime: 0,
    // A page revisited after a write waits for its fresh loader (web W12) instead of showing the cache.
    defaultStaleReloadMode: 'blocking',
    // The sheet fades when the path changes: never on the page's load, nor when only the search of
    // the address changes, nor under a drawer or a window, which then leaves in its own time
    // (design V26); their veil is what tells them. A change that arrives during a fade applies at
    // once, since the router leaves a skipped transition's rejection unhandled. A browser that
    // cannot tell the cases apart changes at once.
    defaultViewTransition: globalThis.CSS?.supports?.('selector(:active-view-transition-type(a))')
      ? {
          types: ({ fromLocation, pathChanged }) =>
            fromLocation &&
            pathChanged &&
            !document.documentElement.matches(':active-view-transition') &&
            !document.querySelector('[data-slot$="-overlay"]')
              ? []
              : false,
        }
      : false,
  })
  return { router, queryClient }
}

export function Conexus({ conexus }: { conexus: ReturnType<typeof createConexus> }) {
  return (
    <StrictMode>
      <CSPProvider disableStyleElements>
        <QueryClientProvider client={conexus.queryClient}>
          <NoticeProvider>
            <RouterProvider router={conexus.router} />
          </NoticeProvider>
        </QueryClientProvider>
      </CSPProvider>
    </StrictMode>
  )
}

const root = document.getElementById('root')
if (root !== null) {
  applyChosenTheme()
  createRoot(root).render(<Conexus conexus={createConexus()} />)
}
