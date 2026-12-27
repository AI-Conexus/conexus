import type { ClientSummary } from '@conexus/contracts'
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
import { cn } from '../../../platform/cn.ts'
import { dayOf } from '../../../platform/dates.ts'
import { i18n } from '../../../platform/i18n.ts'
import { clientsQuery } from '../api/queries.ts'
import { maskedCnpj } from '../utils/cnpj.ts'

const route = getRouteApi('/_app/operations/clients/')

// What the list says after a deletion: the dialog's, or of a client already gone (step 5).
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

/** What a client's row says of its state: who it awaits, or that it is active. */
export function stateText(state: ClientSummary['state']): string {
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

function ClientRow({ client }: { client: ClientSummary }) {
  const { t } = useTranslation('operations')
  return (
    <Row>
      <Link
        to="/operations/clients/$companyId"
        params={{ companyId: client.companyId }}
        // Below sm the date goes under the text, which wraps: the CNPJ and the e-mail stay whole.
        className={cn(rowBody({ kind: 'link' }), 'max-sm:flex-col max-sm:items-stretch')}
      >
        <span className="flex min-w-0 flex-col wrap-anywhere">
          <span>{client.name}</span>
          <span className="text-label text-text-2">
            {i18n.t('operations:list.nameAndCnpj', {
              legalName: client.legalName,
              cnpj: maskedCnpj(client.cnpj),
            })}
          </span>
          <span className="text-label text-text-2">{stateText(client.state)}</span>
        </span>
        <span className="shrink-0 text-label text-text-2">
          {t('list.registeredOn', { registeredAt: dayOf(client.registeredAt) })}
        </span>
      </Link>
    </Row>
  )
}

/** The Operations Central's list of clients, 50 a page, the page in the address (web W18). */
export function Clients() {
  const { t } = useTranslation('operations')
  const { page, notice: arrived } = route.useSearch()
  const navigate = route.useNavigate()
  // The notice is for this visit: it leaves the address, so a reload or a copied link does not repeat it.
  const [notice] = useState(arrived)
  useEffect(() => {
    if (arrived) void navigate({ search: { page }, replace: true })
  }, [arrived, navigate, page])
  const { data } = useSuspenseQuery(clientsQuery(page))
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
          {data.clients.map((client) => (
            <ClientRow key={client.companyId} client={client} />
          ))}
        </List>
      )}
      <Pager next={data.next} param="page" page={page} list={t('list.title')} />
    </div>
  )
}
