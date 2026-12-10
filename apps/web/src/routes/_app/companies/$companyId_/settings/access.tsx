import { createFileRoute, notFound, useRouter } from '@tanstack/react-router'
import { KeyRoundIcon } from 'lucide-react'
import { ReadFailure } from '../../../../../components/states.tsx'
import {
  copiedTablesQuery,
  dataGrantsQuery,
  treatedTablesQuery,
} from '../../../../../hub/access/api/queries.ts'
import { Access, AccessPending } from '../../../../../hub/access/components/access.tsx'
import { ACCESS_TEXT } from '../../../../../hub/access/text.ts'
import { connectionsQuery } from '../../../../../hub/connectors/api/queries.ts'
import { companyQuery, everyMemberQuery } from '../../../../../hub/identity/api/queries.ts'
import { teamsQuery } from '../../../../../hub/identity/api/team-queries.ts'
import { readOrNotFound } from '../../../../../platform/hub.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/settings/access')({
  staticData: {
    section: {
      group: 'company',
      label: 'Acessos',
      icon: KeyRoundIcon,
      summary: 'Quais sistemas, ferramentas e dados cada grupo ou pessoa usa.',
      order: 22,
      keywords: ['acesso', 'permissão', 'grupo', 'sistema', 'ferramenta', 'tabela', 'dado'],
      needs: 'manageDataGrants',
    },
  },
  loader: async ({ context, params }) => {
    const { queryClient } = context
    const { companyId } = params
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
      ]),
    )
  },
  pendingComponent: AccessPending,
  errorComponent: AccessFailure,
  component: Access,
})

/** The grants could not be read: the page's own sentence and a way to read again. */
function AccessFailure({ reset }: { reset: () => void }) {
  const router = useRouter()
  return (
    <ReadFailure text={ACCESS_TEXT.failed} onRetry={() => void router.invalidate().then(reset)} />
  )
}
