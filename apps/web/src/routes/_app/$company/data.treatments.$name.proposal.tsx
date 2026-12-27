import { LakeTableName } from '@conexus/contracts'
import { createFileRoute } from '@tanstack/react-router'
import { ProposalPage } from '../../../features/transformation/components/proposal-page.tsx'
import { idOrNotFound } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'

// The proposal of one treatment, waiting for the yes: what its SQL changes (#2193).
export const Route = createFileRoute('/_app/$company/data/treatments/$name/proposal')({
  staticData: { place: i18n.t('common:nav.treatments') },
  params: {
    parse: (raw) => ({ name: idOrNotFound(LakeTableName, raw.name) }),
    stringify: (p) => p,
  },
  component: ProposalRoute,
})

function ProposalRoute() {
  const { companyId } = Route.useRouteContext()
  const { name } = Route.useParams()
  return <ProposalPage companyId={companyId} name={name} />
}
