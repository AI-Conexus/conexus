import type { AppTables, CompanyNickname, Next, ProjectSummary } from '@conexus/hub-api'
import type { InfiniteData, UseInfiniteQueryResult, UseQueryResult } from '@tanstack/react-query'
import { AppWindowIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LayerCard } from '../../../components/layer-card.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'

type ProjectsPage = { projects: ProjectSummary[]; next: Next; databaseReady: boolean }
export type ProjectsRead = UseInfiniteQueryResult<InfiniteData<ProjectsPage>>
export type AppRead = UseQueryResult<AppTables>

export function hasApp(
  project: ProjectSummary,
): project is ProjectSummary & { appVersion: number } {
  return project.appVersion !== null
}

function appTableCount(data: AppTables): number {
  return data.kind === 'NO_APP' ? 0 : data.tables.length
}

export function AppsCard(props: {
  company: CompanyNickname
  projects: ProjectsRead
  reads: readonly AppRead[]
}) {
  const { t } = useTranslation('copies')
  const { company, projects, reads } = props
  if (projects.isPending || reads.some((read) => read.isPending))
    return <Skeleton className="h-36 w-full" />
  if (projects.isError)
    return <ReadFailure text={t('overview.appsFailed')} onRetry={() => void projects.refetch()} />
  const failed = reads.find((read) => read.isError)
  if (failed !== undefined)
    return <ReadFailure text={t('overview.appsFailed')} onRetry={() => void failed.refetch()} />
  const tables = reads.reduce(
    (total, read) => total + (read.data === undefined ? 0 : appTableCount(read.data)),
    0,
  )
  const apps = reads.filter(
    (read) => read.data !== undefined && appTableCount(read.data) > 0,
  ).length
  return (
    <LayerCard
      title={t('appsLayer')}
      icon={<AppWindowIcon aria-hidden="true" className="size-4 text-text-2" />}
      count={t('overview.appTables', {
        tables: t('tables', { count: tables }),
        apps: t('overview.appsCount', { count: apps }),
      })}
      description={t('overview.appsDescription')}
      company={company}
      search={{ layer: 'apps' }}
    />
  )
}
