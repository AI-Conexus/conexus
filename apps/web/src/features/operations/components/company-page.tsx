import type { CompanyRecord as ClientRecord } from '@conexus/contracts'
import { OPERATOR_INVITES_AS } from '@conexus/contracts'
import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Fact } from '../../../components/fact.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { dayOf } from '../../../lib/dates.ts'
import { failurePhrase } from '../../../lib/failure-sentence.ts'
import { i18n } from '../../../lib/i18n.ts'
import { CompanyPeople } from '../../identity/components/people.tsx'
import { operatedCompanyQuery } from '../api/queries.ts'
import { maskedCnpj } from '../utils/cnpj.ts'
import { CorrectCompanyForm } from './correct-company-form.tsx'
import { DeleteCompanyDialog } from './delete-company-dialog.tsx'
import { FinishDeletion } from './finish-deletion.tsx'
import { CompanyLakeBlock } from './lake.tsx'
import { OwnerInvitationSection } from './owner-invitation.tsx'

const route = getRouteApi('/_app/operations/clients/$companyId')

const STATE_TEXT = {
  ACTIVE: i18n.t('operations:state.active'),
  AWAITING_OWNER: i18n.t('operations:state.awaiting'),
  DELETING: i18n.t('operations:state.deleting'),
} as const

function Data({ company }: { company: ClientRecord }) {
  const { t } = useTranslation('operations')
  const rows: (readonly [string, string])[] = [
    ['CNPJ', maskedCnpj(company.cnpj)],
    [t('fields.legalName'), company.legalName],
    [t('registeredOn'), dayOf(company.registeredAt)],
    ...(company.state.kind === 'ACTIVE'
      ? [[t('activeSince'), dayOf(company.state.activeSince)] as const]
      : []),
  ]
  return (
    <dl className="flex flex-col">
      {rows.map(([term, value]) => (
        <Fact key={term} label={term}>
          {value}
        </Fact>
      ))}
    </dl>
  )
}

/**
 * A company of the Operations Central: its data, and either its administrator's invitation and the
 * correction while it awaits, or its people once active, whom the Central takes out and invites owners to (step 6); and its deletion (step 5).
 * Once active it also shows `kinds`, the account kinds the Central opens for the company (step 11),
 * and, until its deletion starts, the company's data lake.
 */
export function CompanyPage({ kinds }: { kinds?: ReactNode }) {
  const { t } = useTranslation('operations')
  const { companyId } = route.useParams()
  const { convite, ...pages } = route.useSearch()
  const { data } = useSuspenseQuery(operatedCompanyQuery(companyId))
  const { client: company } = data
  const [correcting, setCorrecting] = useState(false)
  const { state } = company
  return (
    <div className="flex flex-col gap-xl">
      <PageHeader
        title={company.name}
        description={<p className="text-label text-text-2">{STATE_TEXT[state.kind]}</p>}
      />
      {state.kind === 'AWAITING_OWNER' &&
        state.ownerInvitation.id === convite &&
        state.ownerInvitation.state === 'PENDING' && (
          <p role="status" className="text-text">
            {t('registeredButBounced', { value: failurePhrase('MAIL_BOUNCED') })}
          </p>
        )}
      {correcting ? (
        <CorrectCompanyForm company={company} onDone={() => setCorrecting(false)} />
      ) : (
        <Data company={company} />
      )}
      {state.kind === 'AWAITING_OWNER' && !correcting && (
        <>
          <div>
            <Button onClick={() => setCorrecting(true)}>{t('correctData')}</Button>
          </div>
          <OwnerInvitationSection companyId={companyId} invitation={state.ownerInvitation} />
        </>
      )}
      {state.kind === 'ACTIVE' && !correcting && (
        <CompanyPeople
          company={{ id: companyId, name: company.name }}
          pages={pages}
          mayInviteAs={OPERATOR_INVITES_AS}
        />
      )}
      {state.kind === 'ACTIVE' && !correcting && kinds}
      {state.kind !== 'DELETING' && !correcting && <CompanyLakeBlock company={company} />}
      {state.kind === 'DELETING' && <FinishDeletion company={company} />}
      {!correcting && state.kind !== 'DELETING' && (
        <div>
          <DeleteCompanyDialog company={company} />
        </div>
      )}
    </div>
  )
}
