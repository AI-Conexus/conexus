import type { CompanyRecordSummary } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ListIcon, PlusIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { NavLink } from '../../../components/nav-main.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuSkeleton,
} from '../../../components/ui/sidebar.tsx'
import { sentenceOf } from '../../../lib/hub.ts'
import { operatedCompaniesQuery } from '../api/queries.ts'
import { stateText } from './companies.tsx'

/** The companies' first page, while it is read: rows of skeleton (web W17). */
function CompaniesLoading() {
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
} as const satisfies Record<CompanyRecordSummary['state']['kind'], 'success' | 'warning' | 'danger'>

/** The Central lists the first company page, each company with the dot of its state. */
export function CompaniesPanel() {
  const { t } = useTranslation('operations')
  const first = useQuery(operatedCompaniesQuery(undefined))
  return (
    <>
      <SidebarGroup>
        <Link to="/operations/clients/new" className={buttonVariants({ variant: 'primary' })}>
          <PlusIcon aria-hidden="true" />
          {t('list.register')}
        </Link>
      </SidebarGroup>
      <SidebarGroup>
        {first.isSuccess && first.data.total > 0 && (
          <SidebarGroupLabel>{t('list.count', { count: first.data.total })}</SidebarGroupLabel>
        )}
        {first.isPending && <CompaniesLoading />}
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
            {first.data.clients.map((company) => (
              <NavLink
                key={company.companyId}
                to="/operations/clients/$companyId"
                params={{ companyId: company.companyId }}
                label={company.name}
                detail={stateText(company.state)}
                tone={stateTone[company.state.kind]}
              />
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
