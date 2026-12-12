import type { CompanyNickname, LakeTableSummary } from '@conexus/hub-api'
import type { UseQueryResult } from '@tanstack/react-query'
import { DatabaseIcon, LayersIcon, WaypointsIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LayerCard } from '../../../components/layer-card.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { i18n } from '../../../platform/i18n.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import type { useTreatedTables } from '../../treatment/api/queries.ts'
import { layerFreshness } from '../utils/freshness.ts'

export type LakeRead = UseQueryResult<LakeTableSummary[]>
export type TreatedRead = ReturnType<typeof useTreatedTables>

function Loading() {
  return <Skeleton className="h-36 w-full" />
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
  if (treated.isPending) return <Loading />
  if (treated.isError)
    return (
      <ReadFailure text={i18n.t('treatment:readFailed')} onRetry={() => void treated.refetch()} />
    )
  const tables = treated.data.tables.filter((table) => table.layer === layer)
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
