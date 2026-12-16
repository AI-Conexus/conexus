import type { CompanyId, LakeTableName, TreatedTable, TreatmentModel } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { SectionTitle } from '../../../components/list.tsx'
import { ObjectColumn, ObjectPath, ObjectTabs } from '../../../components/object-page.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { NotFound, ReadFailure } from '../../../components/states.tsx'
import { Alert, AlertBox } from '../../../components/ui/alert.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { HubFailure } from '../../../platform/hub.ts'
import { levelName } from '../../../platform/lake-folders.ts'
import { tabOf } from '../../../platform/table-search.ts'
import { treatmentModelQuery, useTreatedTables } from '../api/queries.ts'
import { useMay } from '../utils/may.ts'
import { noteOf } from '../utils/quality-sentences.ts'
import { runText } from '../utils/run-sentences.ts'
import { useModelHeader } from './model-header.tsx'
import { Moved } from './moved-table.tsx'
import { ProposeChange } from './new-treatment.tsx'
import { ProposalBand } from './proposal-band.tsx'
import { Refs } from './table-refs.tsx'
import { Runs, SqlTab, Versions } from './treatment-sections.tsx'

type Gold = Extract<TreatedTable, { layer: 'gold' }>

/** Tratamentos › <nome>: the path of a treatment's page, as the approved capture draws it. */
function Path({ name }: { name: LakeTableName }) {
  const { t } = useTranslation('treatment')
  return (
    <ObjectPath
      links={[
        <Link key="treatments" from="/$company" to="/$company/data/treatments">
          {t('page.title')}
        </Link>,
      ]}
      here={levelName(name)}
    />
  )
}

/**
 * What the table's page says of the last run that did not simply swap it: the failure in its banner,
 * or the hold or the warnings in a line. Rodar agora is already in the header.
 */
function RunNotice(props: { companyId: CompanyId; entry: Gold }) {
  const tables = useTreatedTables(props.companyId).data?.tables ?? []
  const run = props.entry.lastRun
  if (run?.status === 'FAILED') {
    return (
      <AlertBox>
        <Alert tone="danger">{runText(run)}</Alert>
      </AlertBox>
    )
  }
  const note = noteOf(props.entry, tables)
  return note === null ? null : <p className="text-danger-text">{note}</p>
}

const route = getRouteApi('/_app/$company/data/treatments/$name/')

/** The three tabs of a treatment's page, a value of the address each (web W18). */
const TreatmentTab = z.enum(['sql', 'lineage', 'runs'])
type TreatmentTab = z.infer<typeof TreatmentTab>

function Body(props: { companyId: CompanyId; entry: Gold; data: TreatmentModel }) {
  const { t } = useTranslation('treatment')
  const { companyId, entry, data } = props
  const may = useMay()
  const tab = tabOf(TreatmentTab, route.useSearch().tab) ?? 'sql'
  const navigate = route.useNavigate()
  const shown = data.active ?? data.proposal
  const propose = may.proposeTreatment && (
    <ProposeChange
      companyId={companyId}
      modelId={entry.id}
      sql={shown?.sql ?? ''}
      tests={shown?.tests ?? []}
      description={data.description}
    />
  )
  const header = useModelHeader({ companyId, data, propose, runs: may.approveTreatment })
  const contents: Record<TreatmentTab, ReactNode> = {
    sql: <SqlTab companyId={companyId} name={data.name} modelId={entry.id} active={data.active} />,
    lineage: (
      <div className="flex min-w-0 flex-col gap-xl">
        <section aria-label={t('tabs.from')} className="flex min-w-0 flex-col gap-sm">
          <SectionTitle>{t('tabs.from')}</SectionTitle>
          <Refs companyId={companyId} refs={shown?.inputs ?? []} none={t('nothingRead')} />
        </section>
        <section aria-label={t('tabs.readBy')} className="flex min-w-0 flex-col gap-sm">
          <SectionTitle>{t('tabs.readBy')}</SectionTitle>
          <Refs companyId={companyId} refs={entry.readBy} none={t('noReader')} />
        </section>
      </div>
    ),
    runs: <Runs companyId={companyId} layer="gold" name={data.name} />,
  }
  const labels: Record<TreatmentTab, string> = {
    sql: t('tabs.sql'),
    lineage: t('page.tabLineage'),
    runs: t('page.tabRuns'),
  }
  return (
    <ObjectColumn path={<Path name={data.name} />}>
      <PageHeader {...header} />
      <RunNotice companyId={companyId} entry={entry} />
      {data.proposal !== null && <ProposalBand name={data.name} proposal={data.proposal} />}
      <div className="flex min-w-0 flex-col gap-xl lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">
          <ObjectTabs
            tabs={TreatmentTab.options.map((id) => ({
              id,
              label: labels[id],
              content: contents[id],
            }))}
            tab={tab}
            onTab={(next) => void navigate({ search: { tab: next }, replace: true })}
          />
        </div>
        <Versions data={data} />
      </div>
    </ObjectColumn>
  )
}

function Model(props: { companyId: CompanyId; entry: Gold }) {
  const { t } = useTranslation('treatment')
  const model = useQuery(treatmentModelQuery(props.companyId, props.entry.id))
  if (model.error instanceof HubFailure && model.error.code === 'NOT_FOUND') return <NotFound />
  if (model.data !== undefined) {
    return <Body companyId={props.companyId} entry={props.entry} data={model.data} />
  }
  return (
    <ObjectColumn path={<Path name={props.entry.name} />}>
      {model.isPending && <Skeleton className="h-24 w-full" />}
      {model.isError && <ReadFailure text={t('readFailed')} onRetry={() => void model.refetch()} />}
    </ObjectColumn>
  )
}

/**
 * One treatment: the band of its proposal, the SQL in use with its tests, where it reads from and
 * who reads it, its runs, and the versions beside them. A name no treatment has is not found (S10),
 * unless a move renamed it.
 */
export function TreatmentPage(props: { companyId: CompanyId; name: LakeTableName }) {
  const { t } = useTranslation('treatment')
  const may = useMay()
  // The Hub reads the treatments to who may propose one (`readTreatment`).
  const allowed = may.proposeTreatment
  const treated = useTreatedTables(props.companyId, allowed)
  const entry = treated.data?.tables.find(
    (one): one is Gold => one.layer === 'gold' && one.name === props.name,
  )
  if (allowed && entry !== undefined) return <Model companyId={props.companyId} entry={entry} />
  const reading = treated.isPending || treated.isFetching
  return (
    <ObjectColumn path={<Path name={props.name} />}>
      {!allowed && <p className="font-medium">{t('noAccess')}</p>}
      {allowed && reading && <Skeleton className="h-24 w-full" />}
      {allowed && treated.isError && !reading && (
        <ReadFailure text={t('readFailed')} onRetry={() => void treated.refetch()} />
      )}
      {allowed && treated.isSuccess && !reading && (
        <Moved
          companyId={props.companyId}
          layer="gold"
          table={props.name}
          missing={<NotFound />}
          treatment
        />
      )}
    </ObjectColumn>
  )
}
