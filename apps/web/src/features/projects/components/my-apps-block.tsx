import type { CompanyId } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { List, Row, rowBody, SectionTitle } from '../../../components/list.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { companyAppsQuery } from '../api/queries.ts'

function AppRows({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('projects')
  const read = useQuery(companyAppsQuery(companyId))
  if (read.isPending) return <Skeleton className="h-24 w-full" />
  if (read.isError)
    return <ReadFailure text={sentenceOf(read.error)} onRetry={() => void read.refetch()} />
  if (read.data.apps.length === 0) {
    return <Empty>{t('myApps.none')}</Empty>
  }
  return (
    <List>
      {read.data.apps.map((app) => (
        <Row key={app.projectId}>
          <a href={`https://${app.address}/`} className={rowBody({ kind: 'link' })}>
            <span className="wrap-anywhere min-w-0">{app.projectName}</span>
          </a>
        </Row>
      ))}
    </List>
  )
}

/** "Seus apps" on the Início of who does not build: the company's apps whose list holds them. */
export function MyAppsBlock({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('projects')
  return (
    <section aria-label={t('myApps.title')} className="flex min-w-0 flex-col gap-md">
      <SectionTitle>{t('myApps.title')}</SectionTitle>
      <AppRows companyId={companyId} />
    </section>
  )
}
