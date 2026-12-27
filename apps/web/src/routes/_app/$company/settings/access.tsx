import { LAKE_LAYERS } from '@conexus/contracts'
import { createFileRoute, notFound, useRouter } from '@tanstack/react-router'
import { KeyRoundIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ReadFailure } from '../../../../components/states.tsx'
import {
  copiedTablesQuery,
  dataGrantsQuery,
  lakeFoldersQuery,
  treatedTablesQuery,
} from '../../../../features/access/api/queries.ts'
import { Access, AccessPending } from '../../../../features/access/components/access.tsx'
import { AccessSearch } from '../../../../features/access/utils/search.ts'
import { connectionsQuery } from '../../../../features/connectors/api/queries.ts'
import { companyQuery, everyMemberQuery } from '../../../../features/identity/api/queries.ts'
import { teamsQuery } from '../../../../features/identity/api/team-queries.ts'
import { readOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/settings/access')({
  staticData: {
    section: {
      group: 'company',
      label: i18n.t('common:section.access'),
      icon: KeyRoundIcon,
      summary: i18n.t('common:section.accessText'),
      order: 22,
      keywords: [
        'acesso',
        i18n.t('common:section.keyword.permission'),
        'grupo',
        'sistema',
        'ferramenta',
        'tabela',
        'dado',
      ],
      needs: 'manageDataGrants',
    },
  },
  validateSearch: AccessSearch,
  loader: async ({ context }) => {
    const { queryClient } = context
    const { companyId } = context
    const { may } = await readOrNotFound(queryClient.query(companyQuery(companyId)))
    if (!may.manageDataGrants) throw notFound()
    await readOrNotFound(
      Promise.all([
        queryClient.query(dataGrantsQuery(companyId)),
        queryClient.query(teamsQuery(companyId)),
        queryClient.query(everyMemberQuery(companyId)),
        queryClient.query(connectionsQuery(companyId)),
        queryClient.query(copiedTablesQuery(companyId)),
        queryClient.query(treatedTablesQuery(companyId)),
        ...LAKE_LAYERS.map((layer) => queryClient.query(lakeFoldersQuery(companyId, layer))),
      ]),
    )
  },
  pendingComponent: AccessPending,
  errorComponent: AccessFailure,
  component: Access,
})

/** The grants could not be read: the page's own sentence and a way to read again. */
function AccessFailure({ reset }: { reset: () => void }) {
  const { t } = useTranslation('access')
  const router = useRouter()
  return <ReadFailure text={t('failed')} onRetry={() => void router.invalidate().then(reset)} />
}
