import type { CompanyRecordSummary } from '@conexus/contracts'
import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { List, Row, rowBody } from '../../../components/list.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { Pager } from '../../../components/pager.tsx'
import { Empty } from '../../../components/states.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { Notice } from '../../../components/ui/notice.tsx'
import { cn } from '../../../lib/cn.ts'
import { dayOf } from '../../../lib/dates.ts'
import { i18n } from '../../../lib/i18n.ts'
import { operatedCompaniesQuery } from '../api/queries.ts'
import { maskedCnpj } from '../utils/cnpj.ts'

const route = getRouteApi('/_app/operations/clients/')

// What the list says after a deletion: the dialog's, or of a company already gone (step 5).
const NOTICES = {
  deleted: i18n.t('operations:list.deleted'),
  gone: i18n.t('operations:list.gone'),
  unconfirmed: i18n.t('operations:list.unanswered'),
} as const

const INVITATION_STATE = {
  PENDING: i18n.t('operations:state.awaiting'),
  EXPIRED: i18n.t('operations:state.expired'),
  DECLINED: i18n.t('operations:state.declined'),
  CANCELED: i18n.t('operations:state.canceled'),
} as const

/** What a company's row says of its state: who it awaits, or that it is active. */
export function stateText(state: CompanyRecordSummary['state']): string {
  switch (state.kind) {
    case 'AWAITING_OWNER': {
      const { ownerInvitation } = state
      return `${INVITATION_STATE[ownerInvitation.state]}: ${ownerInvitation.email}`
    }
    case 'ACTIVE':
      return i18n.t('operations:state.active')
    case 'DELETING':
      return i18n.t('operations:state.deleting')
    default:
      return state satisfies never
  }
}

function CompanyRow({ company }: { company: CompanyRecordSummary }) {
  const { t } = useTranslation('operations')
  return (
    <Row>
      <Link
        to="/operations/clients/$companyId"
        params={{ companyId: company.companyId }}
        // Below sm the date goes under the text, which wraps: the CNPJ and the e-mail stay whole.
        className={cn(rowBody({ kind: 'link' }), 'max-sm:flex-col max-sm:items-stretch')}
      >
        <span className="flex min-w-0 flex-col wrap-anywhere">
          <span>{company.name}</span>
          <span className="text-label text-text-2">
            {i18n.t('operations:list.nameAndCnpj', {
              legalName: company.legalName,
              cnpj: maskedCnpj(company.cnpj),
            })}
          </span>
          <span className="text-label text-text-2">{stateText(company.state)}</span>
        </span>
        <span className="shrink-0 text-label text-text-2">
          {t('list.registeredOn', { registeredAt: dayOf(company.registeredAt) })}
        </span>
      </Link>
    </Row>
  )
}

/** The Operations Central's list of companies, 50 a page, the page in the address (web W18). */
export function Companies() {
  const { t } = useTranslation('operations')
  const { page, notice: arrived } = route.useSearch()
  const navigate = route.useNavigate()
  // The notice is for this visit: it leaves the address, so a reload or a copied link does not repeat it.
  const [notice] = useState(arrived)
  useEffect(() => {
    if (arrived) void navigate({ search: { page }, replace: true })
  }, [arrived, navigate, page])
  const { data } = useSuspenseQuery(operatedCompaniesQuery(page))
  return (
    <div className="flex flex-col gap-xl">
      <PageHeader
        title={t('list.title')}
        actions={
          <Link to="/operations/clients/new" className={buttonVariants({ variant: 'primary' })}>
            {t('list.register')}
          </Link>
        }
      />
      {notice && <Notice>{NOTICES[notice]}</Notice>}
      {data.clients.length === 0 ? (
        <Empty>{t('list.none')}</Empty>
      ) : (
        <List>
          {data.clients.map((company) => (
            <CompanyRow key={company.companyId} company={company} />
          ))}
        </List>
      )}
      <Pager next={data.next} param="page" page={page} list={t('list.title')} />
    </div>
  )
}
