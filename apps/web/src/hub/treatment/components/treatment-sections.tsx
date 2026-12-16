import type { CompanyId, LakeTableName, TreatmentModel, VersionView } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { List, Row, SectionTitle } from '../../../components/list.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { CodeBlock, CodeBlockContent, CodeBlockLine } from '../../../components/ui/code-block.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { clockOf, dayMonthAndHour, lengthText } from '../../../platform/dates.ts'
import { treatedTableRunsQuery } from '../api/queries.ts'
import { runText, versionLine } from '../utils/run-sentences.ts'
import { sqlDiff } from '../utils/sql-diff.ts'
import { Reads, Sql } from './approve.tsx'

const DIFF_TONE = { gone: 'text-danger-text', new: 'text-success-text', same: '' } as const
const DIFF_MARK = { gone: '- ', new: '+ ', same: '  ' } as const

/** The proposal: who proposed it, what its SQL changes against the version in use, and what it reads. */
export function Proposal(props: {
  companyId: CompanyId
  active: VersionView | null
  proposal: VersionView
}) {
  const { t } = useTranslation('treatment')
  const { proposal } = props
  const lines = sqlDiff(props.active?.sql ?? null, proposal.sql)
  return (
    <section aria-label={t('proposal')} className="flex min-w-0 flex-col gap-md">
      <div className="flex flex-wrap items-center gap-md">
        <SectionTitle>{t('proposal')}</SectionTitle>
        <Badge tone="warning">{t('page.versionWaiting', { number: proposal.number })}</Badge>
      </div>
      <p className="text-text-2">
        {t('page.proposalBy', {
          number: proposal.number,
          name: proposal.proposedBy,
          when: dayMonthAndHour(proposal.proposedAt),
        })}
      </p>
      <div className="flex min-w-0 flex-col gap-sm">
        <h3 className="font-medium">{t('page.diff')}</h3>
        <CodeBlock>
          <CodeBlockContent role="region" aria-label={t('page.diff')} tabIndex={0}>
            {[...lines.entries()].map(([at, line]) => (
              <CodeBlockLine key={at}>
                <span className={DIFF_TONE[line.kind]}>{DIFF_MARK[line.kind] + line.text}</span>
              </CodeBlockLine>
            ))}
          </CodeBlockContent>
        </CodeBlock>
      </div>
      <div className="flex flex-col gap-sm">
        <h3 className="font-medium">{t('reads')}</h3>
        <Reads companyId={props.companyId} inputs={proposal.inputs} />
      </div>
    </section>
  )
}

/** The SQL of the version in use, or the sentence that none is. */
export function ActiveSql({ active }: { active: VersionView | null }) {
  const { t } = useTranslation('treatment')
  return (
    <section className="flex min-w-0 flex-col gap-sm">
      <SectionTitle>{t('page.activeSql')}</SectionTitle>
      {active === null ? (
        <p className="text-text-2">{t('noActive')}</p>
      ) : (
        <Sql sql={active.sql} label={t('page.activeSql')} />
      )}
    </section>
  )
}

/** Every version, newest first, the one in use marked. */
export function Versions({ data }: { data: TreatmentModel }) {
  const { t } = useTranslation('treatment')
  return (
    <section aria-label={t('tabs.versions')} className="flex min-w-0 flex-col gap-sm">
      <SectionTitle>{t('tabs.versions')}</SectionTitle>
      <List>
        {data.versions.map((version) => (
          <Row key={version.number}>
            <div className="flex flex-wrap items-center gap-x-md gap-y-xs px-sm py-md">
              <span className="font-medium">{t('version.number', { number: version.number })}</span>
              {version.number === data.active?.number && (
                <Badge tone="success">{t('active')}</Badge>
              )}
              {version.number === data.proposal?.number && (
                <Badge tone="warning">{t('page.waitsApproval')}</Badge>
              )}
              <span className="text-text-2">{versionLine(version)}</span>
            </div>
          </Row>
        ))}
      </List>
    </section>
  )
}

/** The treatment's runs, newest first, each with its start and how long it took (U6 #2231). */
export function Runs(props: { companyId: CompanyId; name: LakeTableName }) {
  const { t } = useTranslation('treatment')
  const runs = useQuery(treatedTableRunsQuery(props.companyId, 'gold', props.name))
  return (
    <section aria-label={t('page.runs')} className="flex min-w-0 flex-col gap-sm">
      <SectionTitle>{t('page.runs')}</SectionTitle>
      {runs.isPending && <Skeleton className="h-24 w-full" />}
      {runs.isError && <ReadFailure text={t('readFailed')} onRetry={() => void runs.refetch()} />}
      {runs.data !== undefined && runs.data.length === 0 && <Empty>{t('page.noRuns')}</Empty>}
      {runs.data !== undefined && runs.data.length > 0 && (
        <List>
          {runs.data.map((run) => (
            <Row key={run.run}>
              <div className="flex flex-wrap items-center gap-x-md gap-y-xs px-sm py-md">
                <span className="tabular-nums">{clockOf(run.startedAt)}</span>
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
