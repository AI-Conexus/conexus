import type { CompanyId, CompanyNickname, LakeTableSummary } from '@conexus/hub-api'
import type { UseQueryResult } from '@tanstack/react-query'
import { useQuery } from '@tanstack/react-query'
import { DatabaseIcon, LayersIcon, SquareIcon, WaypointsIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LayerCard } from '../../../components/layer-card.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { failurePhrase } from '../../../platform/failure-sentence.ts'
import { layerFreshness } from '../../../platform/freshness.ts'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { companyAppTablesQuery } from '../../apps/api/queries.ts'
import type { useTreatedTables } from '../../treatment/api/queries.ts'

export type LakeRead = UseQueryResult<LakeTableSummary[]>
/** The treated tables, `null` for who does not read the treatments: the Hub refuses them the list, and their Prata and Ouro hold nothing they read. */
export type TreatedRead = ReturnType<typeof useTreatedTables> | null

function Loading() {
  return <Skeleton className="h-36 w-full" />
}

export function AppsCard({
  company,
  companyId,
}: {
  company: CompanyNickname
  companyId: CompanyId
}) {
  const { t } = useTranslation('copies')
  const read = useQuery(companyAppTablesQuery(companyId))
  function retry() {
    void read.refetch()
  }
  if (read.isPending) return <Loading />
  if (read.isError) return <ReadFailure text={sentenceOf(read.error)} onRetry={retry} />

  const unavailable: string[] = []
  let tables = 0
  let apps = 0
  for (const { project, tables: answer } of read.data.apps) {
    if (answer.kind === 'UNAVAILABLE') unavailable.push(project.name)
    else {
      tables += answer.count
      if (answer.count > 0) apps += 1
    }
  }
  if (unavailable.length > 0) {
    const phrase = failurePhrase('APP_DATABASE_UNAVAILABLE')
    return (
      <ReadFailure
        text={unavailable.map((name) => `${name}: ${phrase}`).join(' ')}
        onRetry={retry}
      />
    )
  }
  return (
    <LayerCard
      title={t('appsLayer')}
      icon={<SquareIcon aria-hidden="true" className="size-4 text-text-2" />}
      count={t('apps.count', { tables: t('tables', { count: tables }), count: apps })}
      description={t('apps.intro')}
      company={company}
      search={{ layer: 'apps' }}
    />
  )
}

export function BronzeCard(props: { company: CompanyNickname; lake: LakeRead }) {
  const { t } = useTranslation('copies')
  if (props.lake.isPending) return <Loading />
  if (props.lake.isError)
    return <ReadFailure text={t('catalogFailed')} onRetry={() => void props.lake.refetch()} />
  const tables = props.lake.data
  const freshness = layerFreshness(
    'bronze',
    tables.map((table) => ({ kind: 'bronze', lastRun: table.lastRun })),
  )
  return (
    <LayerCard
      title={layerName('bronze')}
      icon={<DatabaseIcon aria-hidden="true" className="size-4 text-text-2" />}
      count={t('tables', { count: tables.length })}
      state={freshness.state}
      tone={freshness.tone}
      write={freshness.write}
      description={i18n.t('common:layers.bronze.lead')}
      schema="bronze"
      company={props.company}
      search={{ layer: 'bronze' }}
    />
  )
}

export function TreatedCard(props: {
  company: CompanyNickname
  layer: 'silver' | 'gold'
  treated: TreatedRead
}) {
  const { t } = useTranslation('copies')
  const { layer, treated, company } = props
  if (treated?.isPending) return <Loading />
  if (treated?.isError)
    return (
      <ReadFailure text={i18n.t('treatment:readFailed')} onRetry={() => void treated.refetch()} />
    )
  const tables = (treated?.data?.tables ?? []).filter((table) => table.layer === layer)
  const freshness = layerFreshness(
    layer,
    tables.map((table) => ({
      kind: layer,
      lastRun: table.lastRun,
      lastBuiltAt: table.lastBuiltAt,
    })),
  )
  return (
    <LayerCard
      title={layerName(layer)}
      icon={
        layer === 'silver' ? (
          <LayersIcon aria-hidden="true" className="size-4 text-text-2" />
        ) : (
          <WaypointsIcon aria-hidden="true" className="size-4 text-text-2" />
        )
      }
      count={t('tables', { count: tables.length })}
      state={freshness.state}
      tone={freshness.tone}
      write={freshness.write}
      description={i18n.t(`common:layers.${layer}.lead`)}
      schema={layer}
      company={company}
      search={{ layer }}
    />
  )
}
