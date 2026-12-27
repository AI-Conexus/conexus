import type { AppVersion, CompanyId, Project, ProjectId } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { List, Row, rowBody, SectionTitle } from '../../../components/list.tsx'
import { Empty, NotFound, ReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { dayAndHour } from '../../../platform/dates.ts'
import { failurePhrase } from '../../../platform/failure-sentence.ts'
import { HubFailure, sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { versionsQuery } from '../api/queries.ts'
import { Publish } from './publish.tsx'

type Scope = { companyId: CompanyId; projectId: ProjectId }
type Access = { project: Pick<Project, 'mayPublish'> }

/**
 * The words of a version's state after its number, "Versão 1 · Na Prévia · Publicada"; a failed one
 * says why, from the failure table (web V35).
 */
function State({ version }: { version: AppVersion }) {
  const { t } = useTranslation('apps')
  if (version.state === 'sending')
    return <span className="text-text-2">{t('versions.sending')}</span>
  if (version.state === 'failed') {
    const why = version.failure === null ? undefined : failurePhrase(version.failure)
    return (
      <span className="text-danger-text">
        {why === undefined ? t('versions.failed') : t('versions.failedBecause', { why })}
      </span>
    )
  }
  const marks = [
    version.live && t('versions.inPreview'),
    version.published && t('versions.published'),
  ].filter(Boolean)
  return marks.length === 0 ? null : (
    <span className="text-fact">{i18n.t('apps:versions.marks', { marks: marks.join(' · ') })}</span>
  )
}

function VersionRow({
  version,
  ...props
}: Scope & Access & { version: AppVersion; onChanged: (message?: string) => void }) {
  const { t } = useTranslation('apps')
  return (
    <Row>
      <div className={rowBody({ kind: 'wrapping' })}>
        <span className="flex min-w-0 flex-col">
          <span>
            {t('versions.version', { number: version.number })} <State version={version} />
          </span>
          <span className="text-label text-text-2">
            {dayAndHour(version.createdAt)}
            {version.sentByName !== null && ` · ${version.sentByName}`}
          </span>
        </span>
        {version.state === 'ready' && !version.published && (
          <Publish {...props} number={version.number} place="row" />
        )}
      </div>
    </Row>
  )
}

function Loading() {
  const { t } = useTranslation('apps')
  return (
    <div className="flex flex-col gap-md">
      <span className="sr-only" role="status">
        {t('versions.loading')}
      </span>
      <Skeleton className="h-12" />
      <Skeleton className="h-12" />
    </div>
  )
}

/**
 * The Versões of a Projeto's app, newest first, each under the number the Builder saved it as. A
 * read that fails shows its sentence and "Tentar de novo"; a Projeto the Hub does not find is the
 * not-found page.
 */
export function Versions({ project, ...scope }: Scope & Access) {
  const { t } = useTranslation('apps')
  const read = useQuery(versionsQuery(scope.companyId, scope.projectId))
  const [stale, setStale] = useState<string>()
  if (read.error instanceof HubFailure && read.error.code === 'NOT_FOUND') return <NotFound />
  return (
    <section className="flex w-full max-w-column flex-col gap-lg">
      <SectionTitle>{t('versions.title')}</SectionTitle>
      {stale !== undefined && <Alert tone="danger">{stale}</Alert>}
      {read.isPending && <Loading />}
      {read.isError && (
        <ReadFailure text={sentenceOf(read.error)} onRetry={() => void read.refetch()} />
      )}
      {read.data?.versions.length === 0 && <Empty>{t('versions.none')}</Empty>}
      {read.data !== undefined && read.data.versions.length > 0 && (
        <List>
          {read.data.versions.map((version) => (
            <VersionRow
              key={version.id}
              {...scope}
              project={project}
              version={version}
              onChanged={setStale}
            />
          ))}
        </List>
      )}
    </section>
  )
}
