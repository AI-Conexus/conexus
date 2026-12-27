import type {
  CompanyId,
  LakeTableName,
  TreatmentModel,
  TreatmentModelId,
  VersionView,
} from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { CircleAlertIcon, CircleCheckIcon, CircleIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { List, Row, SectionTitle } from '../../../components/list.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from '../../../components/ui/code-block.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { cn } from '../../../platform/cn.ts'
import { dayMonthAndHour, lengthText } from '../../../platform/dates.ts'
import { treatedTableRunsQuery } from '../api/queries.ts'
import { approvalLine, runText, versionLine } from '../utils/run-sentences.ts'
import { Tests } from './treated-tests.tsx'

/** The SQL of the version in use with its tests under it, or the sentence that none is. */
export function SqlTab(props: {
  companyId: CompanyId
  name: LakeTableName
  modelId: TreatmentModelId
  active: VersionView | null
}) {
  const { t } = useTranslation('treatment')
  const { active } = props
  return (
    <div className="flex min-w-0 flex-col gap-xl">
      {active === null ? (
        <p className="text-text-2">{t('noActive')}</p>
      ) : (
        <CodeBlock>
          <CodeBlockHeader>
            <CodeBlockTitle>
              {t('page.sqlFile', { name: props.name, number: active.number })}
            </CodeBlockTitle>
          </CodeBlockHeader>
          <CodeBlockContent role="region" aria-label={t('page.activeSql')} tabIndex={0}>
            {[...active.sql.split('\n').entries()].map(([at, line]) => (
              <CodeBlockLine key={at}>{line}</CodeBlockLine>
            ))}
          </CodeBlockContent>
        </CodeBlock>
      )}
      <section aria-label={t('tests.title')} className="flex min-w-0 flex-col gap-sm">
        <SectionTitle>{t('tests.title')}</SectionTitle>
        <Tests
          companyId={props.companyId}
          is={(one) => one.layer === 'gold' && one.id === props.modelId}
        />
      </section>
    </div>
  )
}

/** The sign of a version: in use, waiting for the yes, or past. */
function VersionSign({ active, waiting }: { active: boolean; waiting: boolean }) {
  if (active)
    return <CircleCheckIcon aria-hidden="true" className="size-4 shrink-0 text-success-text" />
  if (waiting)
    return <CircleAlertIcon aria-hidden="true" className="size-4 shrink-0 text-warning-text" />
  return <CircleIcon aria-hidden="true" className="size-4 shrink-0 text-text-2" />
}

/** Every version, newest first, as the card beside the tabs: the one in use, with who approved it, and the one waiting marked. */
export function Versions({ data }: { data: TreatmentModel }) {
  const { t } = useTranslation('treatment')
  return (
    <section
      aria-label={t('tabs.versions')}
      className="flex min-w-0 flex-col gap-sm rounded-card bg-raised p-md shadow-1 lg:w-72 lg:shrink-0"
    >
      <h2 className="font-medium text-label text-text-2">{t('tabs.versions')}</h2>
      <ul className="flex flex-col gap-xs">
        {data.versions.map((version) => {
          const active = version.number === data.active?.number
          const approved = active ? approvalLine(version) : null
          const waiting = version.number === data.proposal?.number
          return (
            <li
              key={version.number}
              aria-current={active ? 'true' : undefined}
              className={cn(
                'flex flex-col gap-xs rounded-control border border-transparent p-sm',
                active && 'border-line bg-surface-3/50',
              )}
            >
              <span className="flex flex-wrap items-center justify-between gap-sm">
                <span className="flex items-center gap-sm font-medium">
                  <VersionSign active={active} waiting={waiting} />
                  {t('version.number', { number: version.number })}
                </span>
                {active && <Badge tone="success">{t('active')}</Badge>}
                {waiting && <Badge tone="warning">{t('page.proposalBadge')}</Badge>}
              </span>
              <span className="text-label text-text-2">{versionLine(version)}</span>
              {approved !== null && <span className="text-label text-text-2">{approved}</span>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** A treated table's runs, newest first, each with its day, its start and how long it took (U6 #2231). */
export function Runs(props: {
  companyId: CompanyId
  layer: 'silver' | 'gold'
  name: LakeTableName
}) {
  const { t } = useTranslation('treatment')
  const runs = useQuery(treatedTableRunsQuery(props.companyId, props.layer, props.name))
  return (
    // The tab Execuções names the list: it draws no title of its own.
    <section aria-label={t('page.runs')} className="flex min-w-0 flex-col gap-sm">
      {runs.isPending && <Skeleton className="h-24 w-full" />}
      {runs.isError && <ReadFailure text={t('readFailed')} onRetry={() => void runs.refetch()} />}
      {runs.data !== undefined && runs.data.length === 0 && <Empty>{t('page.noRuns')}</Empty>}
      {runs.data !== undefined && runs.data.length > 0 && (
        <List>
          {runs.data.map((run) => (
            <Row key={run.run}>
              <div className="flex flex-wrap items-center gap-x-md gap-y-xs px-sm py-md">
                <span className="tabular-nums">{dayMonthAndHour(run.startedAt)}</span>
                <span className="text-text-2 tabular-nums">
                  {lengthText(run.startedAt, run.result.at)}
                </span>
                <span
                  className={
                    run.result.status === 'FAILED' || run.result.status === 'HELD'
                      ? 'text-danger-text'
                      : 'text-text-2'
                  }
                >
                  {runText(run.result)}
                </span>
              </div>
            </Row>
          ))}
        </List>
      )}
    </section>
  )
}
