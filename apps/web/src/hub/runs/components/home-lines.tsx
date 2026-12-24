import type { CompanyId, CompanyNickname } from '@conexus/hub-api'
import { countedAs } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronRightIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { cn } from '../../../platform/cn.ts'
import { dataRunsQuery } from '../api/queries.ts'

/** The Visão geral's line of today's runs, which leads to Execuções (card #2183, criterion 8). */
export function RunsToday(props: { companyId: CompanyId; company: CompanyNickname }) {
  const { t } = useTranslation('runs')
  const read = useQuery(dataRunsQuery(props.companyId))
  if (read.isPending) return <Skeleton className="h-12 w-full" />
  if (read.isError) {
    return <ReadFailure text={t('home.failed')} onRetry={() => void read.refetch()} />
  }
  const { runs } = read.data
  const failed = runs.filter((run) => countedAs(run) === 'failed').length
  return (
    <Link
      from="/$company"
      to="/$company/data/runs"
      params={{ company: props.company }}
      className="flex min-h-row flex-wrap items-center justify-between gap-md rounded-object bg-raised px-md py-sm shadow-1 hover:shadow-2"
    >
      <span className="text-label">
        {t('home.today', { count: runs.length })}
        <span aria-hidden="true" className="mx-xs">
          {t('home.separator')}
        </span>
        <span className={cn(failed > 0 && 'text-danger-text')}>
          {failed === 0 ? t('home.noneFailed') : t('fell', { count: failed })}
        </span>
      </span>
      <span className="flex items-center gap-xs text-label text-text-2">
        {t('home.link')}
        <ChevronRightIcon aria-hidden="true" className="size-4" />
      </span>
    </Link>
  )
}
