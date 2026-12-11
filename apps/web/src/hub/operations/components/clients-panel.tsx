import { useQuery } from '@tanstack/react-query'
import { ListIcon, PlusIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { NavLink } from '../../../components/nav-main.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { SidebarGroup, SidebarMenu, SidebarMenuSkeleton } from '../../../components/ui/sidebar.tsx'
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

/**
 * The Central's panel on Clientes (web W30): the first page of clients, each with its state,
 * "Ver todos os clientes" when there are more, and "Cadastrar cliente". A failed read shows the
 * Hub's sentence in the panel and leaves the page as it is.
 */
export function ClientsPanel() {
  const { t } = useTranslation('operations')
  const first = useQuery(clientsQuery(undefined))
  return (
    <>
      <SidebarGroup>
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
              <NavLink
                key={client.companyId}
                to="/operations/clients/$companyId"
                params={{ companyId: client.companyId }}
                label={client.name}
                detail={stateText(client.state)}
              />
            ))}
          </SidebarMenu>
        )}
      </SidebarGroup>
      <SidebarGroup>
        <SidebarMenu>
          {first.isSuccess && first.data.next.kind === 'MORE' && (
            <NavLink
              to="/operations/clients"
              activeOptions={{ exact: true }}
              icon={ListIcon}
              label={t('nav.seeAllClients', { ns: 'common' })}
            />
          )}
          <NavLink to="/operations/clients/new" icon={PlusIcon} label={t('list.register')} />
        </SidebarMenu>
      </SidebarGroup>
    </>
  )
}
