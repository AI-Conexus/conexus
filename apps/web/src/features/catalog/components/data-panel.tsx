import type { CompanyId, CompanyMay, CompanyNickname } from '@conexus/contracts'
import type { ReactNode } from 'react'
import { SectionPanel } from '../../../components/section-panel.tsx'
import type { Place, SectionId, SectionPanelSpec } from '../../../config/places.ts'
import { panelPlacesFor } from '../../../config/places.ts'
import { i18n } from '../../../platform/i18n.ts'
import { useFailedRuns } from '../../runs/api/queries.ts'
import { useTreatedTables } from '../../transformation/api/queries.ts'
import { useSources } from '../api/sources.ts'
import { isFallen } from '../utils/source-state.ts'
import { DataTree } from './data-tree.tsx'

/**
 * Dados' panel as `config/places.ts` declares it (web W36), lent what only the route and this
 * subject read: the Tratamentos count, the palette, and the Catálogo's tree while it is open.
 */
export function DataPanel(props: {
  section: SectionId
  spec: SectionPanelSpec
  label: string
  companyId: CompanyId
  company: CompanyNickname
  may: CompanyMay
  current: string | undefined
  /** The bodies of other subjects' places, which the route draws (web W6). */
  lent?: Partial<Record<NonNullable<Place['panel']>, ReactNode>>
  onSearch: () => void
}) {
  const { companyId, may } = props
  const places = panelPlacesFor(may, props.section)
  const counted = places.some((place) => place.count === 'treatmentsWaiting')
  const treated = useTreatedTables(companyId, counted)
  const waiting =
    treated.data?.tables.filter((one) => one.layer === 'gold' && one.proposal !== null).length ?? 0
  const fell = useFailedRuns(
    companyId,
    places.some((place) => place.count === 'runsFailed'),
  )
  const down = useSources(
    companyId,
    places.some((place) => place.count === 'sourcesDown'),
  ).sources.filter(isFallen).length
  return (
    <SectionPanel
      label={props.label}
      spec={props.spec}
      places={places}
      current={props.current}
      company={props.company}
      counts={{
        treatmentsWaiting: {
          value: waiting,
          label: i18n.t('treatment:page.waitingCount', { count: waiting }),
        },
        runsFailed:
          fell === null
            ? // Not read is not none: the place says so instead of showing nothing.
              { value: 1, text: i18n.t('runs:unread'), label: i18n.t('runs:unreadLabel') }
            : {
                value: fell,
                tone: 'danger',
                text: i18n.t('runs:fell', { count: fell }),
                label: i18n.t('runs:fell', { count: fell }),
              },
        sourcesDown: {
          value: down,
          tone: 'danger',
          text: i18n.t('copies:sources.down', { count: down }),
          label: i18n.t('copies:sources.down', { count: down }),
        },
      }}
      bodies={{ catalogTree: <DataTree companyId={companyId} />, ...props.lent }}
      onSearch={props.onSearch}
    />
  )
}
