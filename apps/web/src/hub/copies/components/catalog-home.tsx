import type { CompanyId } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { ArrowRightIcon } from 'lucide-react'
import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { Empty } from '../../../components/states.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { useSidebar } from '../../../components/ui/sidebar.tsx'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { useTreatedTables } from '../../treatment/api/queries.ts'
import { lakeTablesListQuery } from '../api/lake-queries.ts'
import { BronzeCard, TreatedCard } from './data-home-cards.tsx'
import { Attention } from './data-home.tsx'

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

function NoSystem() {
  const { t } = useTranslation('copies')
  return (
    <div className="flex flex-col items-start gap-sm">
      <p className="font-medium">{t('noSystem')}</p>
      <Empty>{t('noSystemHint')}</Empty>
      <Link
        from="/$company"
        to="/$company/integrations"
        className="text-text-2 underline underline-offset-2"
      >
        {t('linkSystem')}
      </Link>
    </div>
  )
}

/** The Catálogo's root, "Hoje no lake": what needs the person, then each layer, in the order the data flows. */
export function CatalogHome({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('copies')
  const { company } = companyRoute.useParams()
  const companyName = companyRoute.useRouteContext().company.name
  const lake = useQuery(lakeTablesListQuery(companyId))
  const treated = useTreatedTables(companyId)
  const connections = useQuery(connectionsQuery(companyId))
  const tables = lake.data ?? []
  const treatedTables = treated.data?.tables ?? []
  const nothing = lake.isSuccess && treated.isSuccess && tables.length + treatedTables.length === 0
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
      {nothing ? (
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
          </div>
        </section>
      )}
      {!nothing && lake.isSuccess && treated.isSuccess && (
        <p className="text-label text-text-2">
          {t('catalog.foot', {
            tables: t('tables', { count: total }),
            layers: t('catalog.layers', { count: 3 }),
          })}
        </p>
      )}
    </div>
  )
}
