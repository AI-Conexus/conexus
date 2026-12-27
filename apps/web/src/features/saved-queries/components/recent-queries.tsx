import type { CompanyId } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { HistoryIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ReadFailure } from '../../../components/states.tsx'
import { SidebarMenuButton } from '../../../components/ui/sidebar.tsx'
import { clockOf, dayGroupOf, relativeDayOf } from '../../../platform/dates.ts'
import { sentenceOf } from '../../../platform/hub.ts'
import { ownQueriesQuery } from '../api/queries.ts'

/** The hour of a run of today, and how many days back an older one was. */
function whenOf(at: string): string {
  const now = new Date()
  return dayGroupOf(at, now) === 'TODAY' ? clockOf(at) : relativeDayOf(at, now)
}

/** Recentes: the person's own runs, each on one line; a person who ran none has no section. */
export function RecentQueries(props: { companyId: CompanyId; onPick: (sql: string) => void }) {
  const { t } = useTranslation('queries')
  const recent = useQuery(ownQueriesQuery(props.companyId))
  if (recent.isError) {
    return <ReadFailure text={sentenceOf(recent.error)} onRetry={() => void recent.refetch()} />
  }
  if (recent.data === undefined || recent.data.length === 0) return null
  return (
    <section className="flex flex-col gap-xs">
      <h2 className="px-sm text-eyebrow text-text-2">{t('recent.title')}</h2>
      <ul aria-label={t('recent.title')} className="flex flex-col">
        {recent.data.map((run) => (
          <li key={run.id}>
            <SidebarMenuButton
              className="h-auto items-start py-sm"
              onClick={() => props.onPick(run.query)}
            >
              <HistoryIcon aria-hidden="true" className="mt-0.5" />
              <span className="flex min-w-0 flex-col items-start">
                <span className="w-full truncate font-mono">{run.query}</span>
                <span className="text-eyebrow text-text-2">{whenOf(run.at)}</span>
              </span>
            </SidebarMenuButton>
          </li>
        ))}
      </ul>
    </section>
  )
}
