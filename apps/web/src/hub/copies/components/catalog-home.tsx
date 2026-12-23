import type { CompanyId } from '@conexus/hub-api'
import { LAKE_LAYERS } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { ArrowRightIcon } from 'lucide-react'
import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { useSidebar } from '../../../components/ui/sidebar.tsx'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { ChangedToday } from '../../runs/components/changed-today.tsx'
import { useTreatedTables } from '../../treatment/api/queries.ts'
import { lakeTablesListQuery } from '../api/lake-queries.ts'
import { noSystemLinked } from '../utils/data-systems.ts'
import { useMay } from '../utils/member.ts'
import { NoSystem } from './catalog-notices.tsx'
import { Attention } from './data-home.tsx'
import type { TreatedRead } from './data-home-cards.tsx'
import { AppsCard, BronzeCard, TreatedCard } from './data-home-cards.tsx'

const companyRoute = getRouteApi('/_app/$company')
type GoldModel = Extract<
  NonNullable<ReturnType<typeof useTreatedTables>['data']>['tables'][number],
  { layer: 'gold' }
>

function TreeButton() {
  const { t } = useTranslation('copies')
  const { isMobile, setOpenMobile } = useSidebar()
  if (!isMobile) return null
  return (
    <Button className="self-start" onClick={() => setOpenMobile(true)}>
      {t('catalog.openTree')}
    </Button>
  )
}

/** The Catálogo's root, "Hoje no lake": what needs the person, then each layer, in the order the data flows. */
export function CatalogHome({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('copies')
  const may = useMay()
  const { company } = companyRoute.useParams()
  const companyName = companyRoute.useRouteContext().company.name
  const lake = useQuery(lakeTablesListQuery(companyId))
  const reads = useTreatedTables(companyId, may.proposeTreatment)
  const treated: TreatedRead = may.proposeTreatment ? reads : null
  const connections = useQuery(connectionsQuery(companyId))
  const tables = lake.data ?? []
  const treatedTables = treated?.data?.tables ?? []
  const treatedRead = treated === null || treated.isSuccess
  const nothing = lake.isSuccess && treatedRead && tables.length + treatedTables.length === 0
  const noReadableTables = nothing && !may.manageCopies
  const noSystem = nothing && may.manageCopies && noSystemLinked(connections.data)
  const total = tables.length + treatedTables.length
  const cards = [
    <BronzeCard key="bronze" company={company} lake={lake} />,
    <TreatedCard key="silver" company={company} layer="silver" treated={treated} />,
    <TreatedCard key="gold" company={company} layer="gold" treated={treated} />,
  ]
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      <PageHeader
        title={t('catalog.title')}
        description={
          <p className="max-w-message text-text-2">
            {t('catalog.intro', { company: companyName })}
          </p>
        }
      />
      <TreeButton />
      <Attention
        company={company}
        proposals={treatedTables.filter(
          (table): table is GoldModel => table.layer === 'gold' && table.proposal !== null,
        )}
        failures={tables.filter((table) => table.lastRun?.outcome === 'ERROR')}
        connections={connections.data?.connections ?? []}
      />
      {noReadableTables ? (
        <p className="font-medium">{t('noTableOfRole')}</p>
      ) : noSystem ? (
        <NoSystem />
      ) : (
        <section className="flex min-w-0 flex-col gap-sm" aria-labelledby="catalog-layers">
          <h2 id="catalog-layers" className="text-label font-semibold">
            {t('catalog.layersNow')}
          </h2>
          <div className="grid min-w-0 grid-cols-1 gap-md sm:grid-cols-2 xl:flex xl:items-stretch">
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
                <AppsCard company={company} companyId={companyId} />
              </div>
            )}
          </div>
        </section>
      )}
      {!noSystem && !noReadableTables && (
        <ChangedToday
          companyId={companyId}
          company={company}
          proposals={treatedTables.filter((table): table is GoldModel => table.layer === 'gold')}
        />
      )}
      {!noSystem && !noReadableTables && lake.isSuccess && treatedRead && (
        <p className="text-label text-text-2">
          {t('catalog.foot', {
            tables: t('tables', { count: total }),
            layers: t('catalog.layers', { count: LAKE_LAYERS.length }),
          })}
        </p>
      )}
    </div>
  )
}
