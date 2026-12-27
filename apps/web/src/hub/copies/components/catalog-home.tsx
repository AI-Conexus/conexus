import type { CompanyId } from '@conexus/contracts'
import { LAKE_LAYERS } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { ArrowRightIcon } from 'lucide-react'
import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { OverviewPage } from '../../../components/object-page.tsx'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { ChangedToday } from '../../runs/components/changed-today.tsx'
import { useTreatedTables } from '../../treatment/api/queries.ts'
import { useLakeCatalog } from '../hooks/use-lake-catalog.ts'
import { noSystemLinked } from '../utils/data-systems.ts'
import { useMay } from '../utils/member.ts'
import { NoSystem } from './catalog-notices.tsx'
import { Attention } from './data-home.tsx'
import { AppsCard, LayerCountCard } from './data-home-cards.tsx'
import { TreeButton } from './tree-button.tsx'

const companyRoute = getRouteApi('/_app/$company')
type GoldModel = Extract<
  NonNullable<ReturnType<typeof useTreatedTables>['data']>['tables'][number],
  { layer: 'gold' }
>

/** The Catálogo's root, "Hoje no lake": what needs the person, then each layer, in the order the data flows. */
export function CatalogHome({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('copies')
  const may = useMay()
  const { company } = companyRoute.useParams()
  const companyName = companyRoute.useRouteContext().company.name
  const lake = useLakeCatalog(companyId)
  // The waiting proposals are the treatment's: only who may propose one reads them.
  const treated = useTreatedTables(companyId, may.proposeTreatment)
  const connections = useQuery(connectionsQuery(companyId))
  const tables = lake.data?.tables ?? []
  const gold = (treated.data?.tables ?? []).filter(
    (table): table is GoldModel => table.layer === 'gold',
  )
  const nothing = lake.isSuccess && tables.length === 0
  const noReadableTables = nothing && !may.manageCopies
  const noSystem = nothing && may.manageCopies && noSystemLinked(connections.data)
  const cards = LAKE_LAYERS.map((layer) => (
    <LayerCountCard key={layer} variant="catalog" company={company} layer={layer} lake={lake} />
  ))
  return (
    <OverviewPage
      header={{
        title: t('catalog.title'),
        description: <p className="text-text-2">{t('catalog.intro', { company: companyName })}</p>,
      }}
    >
      <TreeButton />
      <Attention
        company={company}
        proposals={gold.filter((table) => table.proposal !== null)}
        failures={tables.filter(
          (table) => table.freshness.kind === 'COPY' && table.freshness.run.outcome === 'ERROR',
        )}
        connections={connections.data?.connections ?? []}
        failuresAs="banners"
        onRetryProposals={treated.isError ? () => void treated.refetch() : undefined}
        onRetryConnections={connections.isError ? () => void connections.refetch() : undefined}
      />
      {noReadableTables ? (
        <p className="font-medium">{t('noTableOfRole')}</p>
      ) : noSystem ? (
        <NoSystem />
      ) : (
        <div className="flex min-w-0 flex-col gap-md">
          <h2 id="catalog-layers" className="text-label font-semibold">
            {t('catalog.layersNow')}
          </h2>
          <section
            aria-labelledby="catalog-layers"
            className="grid min-w-0 grid-cols-1 gap-md sm:grid-cols-2 xl:flex xl:items-stretch"
          >
            {cards.map((card, at) => (
              <Fragment key={card.key}>
                <div className="min-w-0 xl:flex-1">{card}</div>
                {at < cards.length - 1 && (
                  <ArrowRightIcon
                    aria-hidden="true"
                    className="hidden size-4 shrink-0 self-center text-text-2 xl:block"
                  />
                )}
              </Fragment>
            ))}
            {may.viewAppData && (
              <div className="min-w-0 xl:flex-1">
                <AppsCard variant="catalog" company={company} companyId={companyId} />
              </div>
            )}
          </section>
        </div>
      )}
      {!noSystem && !noReadableTables && (
        <ChangedToday companyId={companyId} company={company} proposals={gold} />
      )}
      {!noSystem && !noReadableTables && lake.isSuccess && (
        <p className="text-label text-text-2">
          {t('catalog.foot', {
            tables: t('tables', { count: tables.length }),
            layers: t('catalog.layers', { count: LAKE_LAYERS.length }),
          })}
        </p>
      )}
    </OverviewPage>
  )
}
