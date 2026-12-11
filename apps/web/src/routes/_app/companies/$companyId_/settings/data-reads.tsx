import type { ConnectionId } from '@conexus/hub-api'
import { listDataReads } from '@conexus/hub-api'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, getRouteApi, notFound, useRouter } from '@tanstack/react-router'
import { ScrollTextIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { ReadFailure } from '../../../../../components/states.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../../../components/ui/tabs.tsx'
import { connectionsQuery } from '../../../../../hub/connectors/api/queries.ts'
import { ADMIN_TEXT } from '../../../../../hub/data/admin-text.ts'
import { adminEntriesQuery, dataReadsQuery } from '../../../../../hub/data/api/queries.ts'
import { AdminEntries } from '../../../../../hub/data/components/admin-entries.tsx'
import { DataReads, DataReadsPending } from '../../../../../hub/data/components/data-reads.tsx'
import { TEXT as DATA_READS_TEXT } from '../../../../../hub/data/text.ts'
import { companyQuery, everyMemberQuery } from '../../../../../hub/identity/api/queries.ts'
import { teamsQuery } from '../../../../../hub/identity/api/team-queries.ts'
import { projectsQuery } from '../../../../../hub/projects/api/queries.ts'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { i18n } from '../../../../../platform/i18n.ts'

const filters = listDataReads.input.query.shape

const Search = z.object({
  tab: z.literal('admin').optional().catch(undefined),
  person: filters.person.catch(undefined),
  agent: filters.agent.catch(undefined),
  table: filters.table.catch(undefined),
  outcome: filters.outcome.catch(undefined),
  page: filters.page.catch(undefined),
  read: z.uuid().optional().catch(undefined),
})

export const Route = createFileRoute('/_app/companies/$companyId_/settings/data-reads')({
  staticData: {
    section: {
      group: 'company',
      label: i18n.t('common:section.dataReads'),
      icon: ScrollTextIcon,
      summary: i18n.t('common:section.dataReadsText'),
      order: 27,
      keywords: ['registro', 'leitura', 'auditoria', 'agente', 'consulta', 'exportar'],
      needs: 'readDataReads',
    },
  },
  validateSearch: Search,
  // Opening a read is the same page: only the filters and the page read again.
  loaderDeps: ({ search: { read: _, ...deps } }) => deps,
  loader: async ({ context, params, deps }) => {
    const { queryClient } = context
    const { companyId } = params
    const { may } = await readOrNotFound(queryClient.query(companyQuery(companyId)))
    if (!may.readDataReads) throw notFound()
    const { page, tab, ...shown } = deps
    if (tab === 'admin') {
      if (!may.readAdminEntries) throw notFound()
      await readOrNotFound(
        Promise.all([
          queryClient.query(adminEntriesQuery(companyId, page)),
          queryClient.query(projectsQuery(companyId, undefined)),
          queryClient.query(connectionsQuery(companyId)),
          queryClient.query(teamsQuery(companyId)),
        ]),
      )
      return
    }
    await readOrNotFound(
      Promise.all([
        queryClient.query(dataReadsQuery(companyId, shown, page)),
        queryClient.query(everyMemberQuery(companyId)),
        queryClient.query(connectionsQuery(companyId)),
      ]),
    )
  },
  pendingComponent: DataReadsPending,
  errorComponent: DataReadsFailure,
  component: RegistroPage,
})

/** The Registro could not be read: its own sentence and a way to read again. */
function DataReadsFailure({ reset }: { reset: () => void }) {
  const router = useRouter()
  const { tab } = route.useSearch()
  return (
    <ReadFailure
      text={tab === 'admin' ? ADMIN_TEXT.failed : DATA_READS_TEXT.failed}
      onRetry={() => void router.invalidate().then(reset)}
    />
  )
}

const route = getRouteApi('/_app/companies/$companyId_/settings/data-reads')

/** The owner has two tabs, each in the address; whoever else reads the Registro sees only the reads. */
function RegistroPage() {
  const { t } = useTranslation('common')
  const { companyId } = route.useParams()
  const { tab } = route.useSearch()
  const navigate = route.useNavigate()
  const { may } = useSuspenseQuery(companyQuery(companyId)).data
  if (!may.readAdminEntries) return <DataReadsPage />
  return (
    <Tabs
      value={tab ?? 'reads'}
      onValueChange={(value) =>
        void navigate({ search: { tab: value === 'admin' ? 'admin' : undefined } })
      }
    >
      <TabsList>
        <TabsTrigger value="reads">{t('section.reads')}</TabsTrigger>
        <TabsTrigger value="admin">{t('section.administration')}</TabsTrigger>
      </TabsList>
      <TabsContent value="reads">{tab === undefined && <DataReadsPage />}</TabsContent>
      <TabsContent value="admin">{tab === 'admin' && <AdminPage />}</TabsContent>
    </Tabs>
  )
}

function AdminPage() {
  const { companyId } = route.useParams()
  const { page } = route.useSearch()
  const { projects } = useSuspenseQuery(projectsQuery(companyId, undefined)).data
  const { connections, connectors } = useSuspenseQuery(connectionsQuery(companyId)).data
  const { teams } = useSuspenseQuery(teamsQuery(companyId)).data
  return (
    <AdminEntries
      companyId={companyId}
      page={page}
      names={{
        project: (id) => projects.find((project) => project.id === id)?.name,
        connection: (id) => connections.find((connection) => connection.id === id)?.name,
        connector: (id) => connectors.find((connector) => connector.id === id)?.name,
        team: (id) => teams.find((team) => team.id === id)?.name,
      }}
    />
  )
}

/** The people's and the connections' names come from their owners here, so the Registro imports none of them. */
function DataReadsPage() {
  const { companyId } = route.useParams()
  const { person } = route.useRouteContext()
  const members = useSuspenseQuery(everyMemberQuery(companyId)).data
  const { connections } = useSuspenseQuery(connectionsQuery(companyId)).data
  const connectionNames = new Map<ConnectionId, string>(
    connections.map((connection) => [connection.id, connection.name]),
  )
  return (
    <DataReads
      lists={{
        people: members.map((member) => ({ id: member.personId, name: member.name })),
        tables: [],
        names: {
          connection: (id) => connectionNames.get(id),
        },
        viewer: person.id,
      }}
    />
  )
}
