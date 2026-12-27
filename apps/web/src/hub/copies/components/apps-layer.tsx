import type { AppTables, CompanyId, ProjectSummary } from '@conexus/contracts'
import type { UseQueryResult } from '@tanstack/react-query'
import { useInfiniteQuery, useQueries } from '@tanstack/react-query'
import { Link, useParams, useRouter } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import type { LayerColumn } from '../../../components/layer-list.tsx'
import { LayerList, RowLink } from '../../../components/layer-list.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button, buttonVariants } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { appTablesQuery } from '../../apps/api/queries.ts'
import { countText } from '../../apps/components/data.tsx'
import { projectsPagedQuery } from '../../projects/api/queries.ts'
import { appsColumns, systemText, versionText } from '../utils/copied-table-sentences.ts'

type AppProject = ProjectSummary & { appVersion: number }

function hasApp(project: ProjectSummary): project is AppProject {
  return project.appVersion !== null
}

/** The tables the app keeps: none for a Projeto the Hub says has no app. */
function appTablesOf(data: AppTables) {
  return data.kind === 'NO_APP' ? [] : data.tables
}

function GroupHead(props: { project: AppProject; title: string }) {
  const { t } = useTranslation('copies')
  const { project, title } = props
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-md">
      <h2 className="font-medium">{title}</h2>
      <Link
        from="/$company"
        to="/$company/projects/$project/data"
        params={{ project: project.addressName ?? project.id }}
        className={`${buttonVariants({ variant: 'ghost', size: 'sm' })} w-fit`}
      >
        {t('apps.openProject')}
      </Link>
    </div>
  )
}

type AppTable = ReturnType<typeof appTablesOf>[number]

function columnsOf(project: AppProject): readonly LayerColumn<AppTable>[] {
  const [table, version, rows] = appsColumns()
  return [
    {
      id: table,
      header: table,
      cell: (one) => <RowLink className="font-mono text-fact">{one.name}</RowLink>,
    },
    { id: version, header: version, cell: () => versionText(project) },
    {
      id: rows,
      header: rows,
      align: 'right',
      cell: (one) => <span className="tabular-nums">{countText(one.rows)}</span>,
    },
  ]
}

function ProjectGroup(props: { project: AppProject; read: UseQueryResult<AppTables> }) {
  const { project, read } = props
  const router = useRouter()
  const { company } = useParams({ from: '/_app/$company' })
  if (read.isPending) return <Skeleton className="h-16 w-full" />
  if (read.isError) {
    return (
      <section aria-label={project.name} className="flex flex-col gap-sm">
        <GroupHead project={project} title={project.name} />
        <ReadFailure text={sentenceOf(read.error)} onRetry={() => void read.refetch()} />
      </section>
    )
  }
  const tables = appTablesOf(read.data)
  if (tables.length === 0) return null
  return (
    <section aria-label={project.name} className="flex flex-col gap-sm">
      <GroupHead project={project} title={systemText(project.name, [], tables.length)} />
      <LayerList
        label={project.name}
        rows={tables}
        columns={columnsOf(project)}
        rowKey={(table) => table.name}
        rowHref={(table) =>
          router.buildLocation({
            to: '/$company/projects/$project/data/$table',
            params: { company, project: project.addressName ?? project.id, table: table.name },
          }).href
        }
        // A Projeto with no table has no group: the layer's own notice speaks for all of them.
        empty={null}
      />
    </section>
  )
}

/**
 * The **Apps** layer of Dados: the tables each app of the company keeps, by Projeto, with the version
 * they belong to and their row counts, for reading only. The Projetos come a page at a time and the
 * next page only when the person asks (**Mais Projetos**); a Projeto that fails to answer says so in
 * its own group.
 */
export function AppsLayer({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('copies')
  const projects = useInfiniteQuery(projectsPagedQuery(companyId, undefined))
  const withApp = (projects.data?.pages ?? []).flatMap((page) => page.projects).filter(hasApp)
  const reads = useQueries({ queries: withApp.map((one) => appTablesQuery(companyId, one.id)) })
  if (projects.isPending) return <Skeleton className="h-24 w-full" />
  if (projects.isError && withApp.length === 0) {
    return <ReadFailure text={sentenceOf(projects.error)} onRetry={() => void projects.refetch()} />
  }
  const nothing = reads.every((read) => read.isSuccess && appTablesOf(read.data).length === 0)
  return (
    <div className="flex flex-col gap-lg">
      <p className="text-text-2">{t('apps.intro')}</p>
      {nothing && !projects.hasNextPage && <Empty>{t('apps.empty')}</Empty>}
      {withApp.flatMap((project, at) => {
        const read = reads[at]
        return read === undefined
          ? []
          : [<ProjectGroup key={project.id} project={project} read={read} />]
      })}
      {projects.hasNextPage && (
        <Button
          className="self-start"
          disabled={projects.isFetchingNextPage}
          onClick={() => void projects.fetchNextPage()}
        >
          {t('apps.moreProjects')}
        </Button>
      )}
      {projects.isError && <Alert tone="danger">{sentenceOf(projects.error)}</Alert>}
    </div>
  )
}
