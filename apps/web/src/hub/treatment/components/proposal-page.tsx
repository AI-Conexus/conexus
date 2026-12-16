import type { CompanyId, LakeTableName, TreatedTable, VersionView } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { SectionTitle } from '../../../components/list.tsx'
import { ObjectColumn, ObjectPath } from '../../../components/object-page.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { NotFound, ReadFailure } from '../../../components/states.tsx'
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from '../../../components/ui/code-block.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { cn } from '../../../platform/cn.ts'
import { dayMonthAndHour } from '../../../platform/dates.ts'
import { HubFailure } from '../../../platform/hub.ts'
import { levelName } from '../../../platform/lake-folders.ts'
import { treatmentModelQuery, useTreatedTables } from '../api/queries.ts'
import { useMay } from '../utils/may.ts'
import { sqlDiff } from '../utils/sql-diff.ts'
import { Approve, Reads } from './approve.tsx'

const route = getRouteApi('/_app/$company/data/treatments/$name/proposal')

type Gold = Extract<TreatedTable, { layer: 'gold' }>

const LINE_TONE = { gone: 'bg-danger/10', new: 'bg-success/10', same: '' } as const
const LINE_MARK = { gone: '- ', new: '+ ', same: '  ' } as const

/** Dados › Tratamentos › <nome> › Proposta v<n>: the path of a proposal's page. */
function Path(props: { name: LakeTableName; number: number | null }) {
  const { t } = useTranslation('treatment')
  const { t: common } = useTranslation('common')
  return (
    <ObjectPath
      links={[
        <Link key="data" from="/$company" to="/$company/data">
          {common('nav.sectionData')}
        </Link>,
        <Link key="treatments" from="/$company" to="/$company/data/treatments">
          {t('page.title')}
        </Link>,
        <Link
          key="treatment"
          from="/$company"
          to="/$company/data/treatments/$name"
          params={{ name: props.name }}
        >
          {levelName(props.name)}
        </Link>,
      ]}
      here={props.number === null ? undefined : t('proposal.here', { number: props.number })}
    />
  )
}

/** What the proposal's SQL changes against the version in use, the whole SQL with its lines marked. */
function Difference(props: {
  name: LakeTableName
  active: VersionView | null
  proposal: VersionView
}) {
  const { t } = useTranslation('treatment')
  const { active, proposal } = props
  const lines = sqlDiff(active?.sql ?? null, proposal.sql)
  const added = lines.filter((line) => line.kind === 'new').length
  const removed = lines.filter((line) => line.kind === 'gone').length
  const title =
    active === null
      ? t('proposal.sqlNew', { number: proposal.number })
      : t('proposal.sqlFrom', { from: active.number, number: proposal.number })
  return (
    <section className="flex min-w-0 flex-col gap-sm">
      <SectionTitle>{title}</SectionTitle>
      <CodeBlock>
        <CodeBlockHeader className="justify-between">
          <CodeBlockTitle>{t('proposal.file', { name: props.name })}</CodeBlockTitle>
          <span className="flex gap-sm font-mono text-fact tabular-nums">
            <span className="text-success-text">{t('proposal.added', { count: added })}</span>
            <span className="text-danger-text">{t('proposal.removed', { count: removed })}</span>
          </span>
        </CodeBlockHeader>
        <CodeBlockContent role="region" aria-label={title} tabIndex={0}>
          {[...lines.entries()].map(([at, line]) => (
            <CodeBlockLine key={at} data-change={line.kind} className={cn(LINE_TONE[line.kind])}>
              {LINE_MARK[line.kind] + line.text}
            </CodeBlockLine>
          ))}
        </CodeBlockContent>
      </CodeBlock>
    </section>
  )
}

function Body(props: { companyId: CompanyId; entry: Gold }) {
  const { t } = useTranslation('treatment')
  const { companyId, entry } = props
  const navigate = route.useNavigate()
  const model = useQuery(treatmentModelQuery(companyId, entry.id))
  const proposal = model.data?.proposal ?? null
  const gone = model.error instanceof HubFailure && model.error.code === 'NOT_FOUND'
  return (
    <ObjectColumn path={<Path name={entry.name} number={proposal?.number ?? null} />}>
      {model.isPending && <Skeleton className="h-24 w-full" />}
      {model.isError && !gone && (
        <ReadFailure text={t('readFailed')} onRetry={() => void model.refetch()} />
      )}
      {(gone || (model.isSuccess && proposal === null)) && <NotFound />}
      {proposal !== null && (
        <>
          <PageHeader
            title={t('proposal.title', { number: proposal.number, name: entry.name })}
            description={
              <p className="text-text-2">
                {t('proposal.lead', {
                  name: proposal.proposedBy,
                  when: dayMonthAndHour(proposal.proposedAt),
                })}
              </p>
            }
            actions={
              <Approve
                companyId={companyId}
                modelId={entry.id}
                name={entry.name}
                proposal={proposal}
                label={t('proposal.approve', { number: proposal.number })}
                onApproved={() => void navigate({ to: '/$company/data/treatments/$name' })}
              />
            }
          />
          <Difference name={entry.name} active={model.data?.active ?? null} proposal={proposal} />
          <section className="flex min-w-0 flex-col gap-sm">
            <SectionTitle>{t('reads')}</SectionTitle>
            <Reads companyId={companyId} inputs={proposal.inputs} />
          </section>
        </>
      )}
    </ObjectColumn>
  )
}

/**
 * The proposal of one treatment: who proposed it, its SQL against the version in use, what it
 * reads, and Aprovar for who approves. A name with nothing waiting is not found (S10).
 */
export function ProposalPage(props: { companyId: CompanyId; name: LakeTableName }) {
  const { t } = useTranslation('treatment')
  const reads = useMay().proposeTreatment
  const treated = useTreatedTables(props.companyId, reads)
  const entry = treated.data?.tables.find(
    (one): one is Gold => one.layer === 'gold' && one.name === props.name,
  )
  if (reads && entry !== undefined) return <Body companyId={props.companyId} entry={entry} />
  const reading = treated.isPending || treated.isFetching
  return (
    <ObjectColumn path={<Path name={props.name} number={null} />}>
      {!reads && <p className="font-medium">{t('noAccess')}</p>}
      {reads && reading && <Skeleton className="h-24 w-full" />}
      {reads && treated.isError && !reading && (
        <ReadFailure text={t('readFailed')} onRetry={() => void treated.refetch()} />
      )}
      {reads && treated.isSuccess && !reading && <NotFound />}
    </ObjectColumn>
  )
}
