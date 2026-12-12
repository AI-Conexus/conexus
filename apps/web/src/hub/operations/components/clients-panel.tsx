import type { ClientSummary } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ListIcon, PlusIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { NavLink } from '../../../components/nav-main.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
} from '../../../components/ui/sidebar.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { clientsQuery } from '../api/queries.ts'
import { stateText } from './clients.tsx'

/** The clients' first page, while it is read: rows of skeleton (web W17). */
function ClientsLoading() {
  const { t } = useTranslation('common')
  return (
    <div role="status">
      <span className="sr-only">{t('states.loading')}</span>
      <SidebarMenuSkeleton />
      <SidebarMenuSkeleton />
      <SidebarMenuSkeleton />
    </div>
  )
}

const stateTone = {
  ACTIVE: 'success',
  AWAITING_OWNER: 'warning',
  DELETING: 'danger',
} as const satisfies Record<ClientSummary['state']['kind'], 'success' | 'warning' | 'danger'>

function ClientLink({ client }: { client: ClientSummary }) {
  const state = stateText(client.state)
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="lg"
        tooltip={client.name}
        aria-label={`${client.name}, ${state}`}
        render={<Link to="/operations/clients/$companyId" params={{ companyId: client.companyId }} />}
      >
        <span className="grid min-w-0 gap-0.5">
          <span className="truncate">{client.name}</span>
          <Badge tone={stateTone[client.state.kind]} className="max-w-full before:shrink-0">
            <span className="truncate">{state}</span>
          </Badge>
        </span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/** The Central lists the first client page and counts it only when it is the whole list. */
export function ClientsPanel() {
  const { t } = useTranslation('operations')
  const first = useQuery(clientsQuery(undefined))
  return (
    <>
      <SidebarGroup>
        <Link to="/operations/clients/new" className={buttonVariants({ variant: 'primary' })}>
          <PlusIcon aria-hidden="true" />
          {t('list.register')}
        </Link>
      </SidebarGroup>
      <SidebarGroup>
        {first.isSuccess && first.data.next.kind === 'END' && first.data.clients.length > 0 && (
          <SidebarGroupLabel>{t('list.count', { count: first.data.clients.length })}</SidebarGroupLabel>
        )}
        {first.isPending && <ClientsLoading />}
        {first.isError && (
          <div className="px-sm">
            <ReadFailure text={sentenceOf(first.error)} onRetry={() => void first.refetch()} />
          </div>
        )}
        {first.isSuccess && first.data.clients.length === 0 && (
          <div className="px-sm">
            <Empty>{t('list.none')}</Empty>
          </div>
        )}
        {first.isSuccess && first.data.clients.length > 0 && (
          <SidebarMenu>
            {first.data.clients.map((client) => (
              <ClientLink key={client.companyId} client={client} />
            ))}
          </SidebarMenu>
        )}
      </SidebarGroup>
      {first.isSuccess && first.data.next.kind === 'MORE' && (
        <SidebarGroup>
          <SidebarMenu>
            <NavLink
              to="/operations/clients"
              activeOptions={{ exact: true }}
              icon={ListIcon}
              label={t('nav.seeAllClients', { ns: 'common' })}
            />
          </SidebarMenu>
        </SidebarGroup>
      )}
    </>
  )
}
