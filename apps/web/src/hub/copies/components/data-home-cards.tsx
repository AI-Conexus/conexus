import type { CompanyId, CompanyNickname, LakeCatalog, LakeLayer } from '@conexus/contracts'
import type { UseQueryResult } from '@tanstack/react-query'
import { useQuery } from '@tanstack/react-query'
import { SquareIcon } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { LayerStage } from '../../../components/layer-flow.tsx'
import { LayerRing } from '../../../components/layer-glyph.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { failurePhrase } from '../../../platform/failure-sentence.ts'
import { freshnessOf, layerFreshness } from '../../../platform/freshness.ts'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { companyAppTablesQuery } from '../../apps/api/queries.ts'

export type LakeRead = UseQueryResult<LakeCatalog>

function Loading() {
  return <Skeleton className="h-36 w-full" />
}

type Variant = 'overview' | 'catalog'

/** "13 tabelas" with its number large, as the Visão geral's cards say it. */
function BigCount({ count }: { count: number }) {
  return (
    <Trans
      t={useTranslation('copies').t}
      i18nKey="overview.count"
      count={count}
      components={{ n: <span className="font-display text-title text-text" /> }}
    />
  )
}

export function AppsCard({
  variant,
  company,
  companyId,
}: {
  variant: Variant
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
    <LayerStage
      variant={variant}
      title={t('appsLayer')}
      icon={<SquareIcon aria-hidden="true" className="size-8 text-text-2" />}
      count={t('apps.count', { tables: t('tables', { count: tables }), count: apps })}
      description={t('apps.intro')}
      company={company}
      search={{ layer: 'apps' }}
    />
  )
}

/** The layer each one feeds, which its cable reaches. */
const NEXT: Partial<Record<LakeLayer, LakeLayer>> = { bronze: 'silver', silver: 'gold' }

export function LayerCountCard(props: {
  variant: Variant
  company: CompanyNickname
  layer: LakeLayer
  lake: LakeRead
}) {
  const { t } = useTranslation('copies')
  const { variant, layer, lake, company } = props
  if (lake.isPending) return <Loading />
  if (lake.isError)
    return <ReadFailure text={t('catalogFailed')} onRetry={() => void lake.refetch()} />
  const tables = lake.data.tables.filter((table) => table.layer === layer)
  const freshness = layerFreshness(layer, tables.map(freshnessOf))
  const behind = freshness.tone === 'danger' || freshness.tone === 'warning'
  const next = NEXT[layer]
  const nextTone =
    next &&
    layerFreshness(next, lake.data.tables.filter((table) => table.layer === next).map(freshnessOf))
      .tone
  return (
    <LayerStage
      variant={variant}
      title={layerName(layer)}
      icon={<LayerRing layer={layer} className="size-8" />}
      linked={next !== undefined}
      lit={nextTone === 'success' || nextTone === 'neutral'}
      count={<BigCount count={tables.length} />}
      state={freshness.state}
      tone={freshness.tone}
      current={
        variant === 'overview' && behind && freshness.current > 0
          ? t('freshness.someCurrent', { count: freshness.current })
          : null
      }
      write={freshness.write}
      description={i18n.t(`common:layers.${layer}.lead`)}
      schema={layer}
      company={company}
      search={{ layer }}
    />
  )
}
