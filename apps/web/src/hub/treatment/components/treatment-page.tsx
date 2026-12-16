import type { CompanyId, LakeTableName, TreatedTable, TreatmentModel } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Fact } from '../../../components/fact.tsx'
import { ObjectColumn, ObjectPath } from '../../../components/object-page.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { NotFound, ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { HubFailure } from '../../../platform/hub.ts'
import { levelName } from '../../../platform/lake-folders.ts'
import { treatmentModelQuery, useTreatedTables } from '../api/queries.ts'
import { useMay } from '../utils/may.ts'
import { activeValue } from '../utils/run-sentences.ts'
import { useModelHeader } from './model-header.tsx'
import { Moved } from './moved-table.tsx'
import { ProposeChange } from './new-treatment.tsx'
import { Refs } from './table-refs.tsx'
import { Tests } from './treated-tests.tsx'
import { ActiveSql, Proposal, Runs, Versions } from './treatment-sections.tsx'

type Gold = Extract<TreatedTable, { layer: 'gold' }>

/** Dados › Tratamentos › <nome>: the path of a treatment's page. */
function Path({ name }: { name: LakeTableName }) {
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
      ]}
      here={levelName(name)}
    />
  )
}

function Body(props: { companyId: CompanyId; entry: Gold; data: TreatmentModel }) {
  const { t } = useTranslation('treatment')
  const { companyId, entry, data } = props
  const may = useMay()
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
  const header = useModelHeader({
    companyId,
    modelId: entry.id,
    data,
    entry,
    propose,
    grants: may.manageDataGrants,
  })
  return (
    <ObjectColumn path={<Path name={data.name} />}>
      <PageHeader {...header} />
      <dl className="flex flex-col">
        <Fact label={t('active')}>
          {data.active === null ? t('noActive') : activeValue(data.active)}
        </Fact>
      </dl>
      {data.proposal !== null && (
        <Proposal companyId={companyId} active={data.active} proposal={data.proposal} />
      )}
      <ActiveSql active={data.active} />
      <section aria-label={t('tests.title')} className="flex min-w-0 flex-col gap-sm">
        <h2 className="font-display text-title">{t('tests.title')}</h2>
        <Tests companyId={companyId} is={(one) => one.layer === 'gold' && one.id === entry.id} />
      </section>
      <Runs companyId={companyId} name={data.name} />
      <Versions data={data} />
      <section aria-label={t('tabs.from')} className="flex min-w-0 flex-col gap-sm">
        <h2 className="font-display text-title">{t('tabs.from')}</h2>
        <Refs companyId={companyId} refs={shown?.inputs ?? []} none={t('nothingRead')} />
      </section>
      <section aria-label={t('tabs.readBy')} className="flex min-w-0 flex-col gap-sm">
        <h2 className="font-display text-title">{t('tabs.readBy')}</h2>
        <Refs companyId={companyId} refs={entry.readBy} none={t('noReader')} />
      </section>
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
 * One treatment and its proposal: the SQL in use, the difference waiting, the tests, the runs
 * and the versions. A name no treatment has is not found (S10), unless a move renamed it.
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
      {allowed && treated.isError && (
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
