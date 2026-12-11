import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Empty } from '../../../components/states.tsx'
import { ToggleGroup, ToggleGroupItem } from '../../../components/ui/toggle-group.tsx'
import { chartShapeOf } from '../utils/chart-shape.ts'
import { Bars } from './bars.tsx'
import type { Rows } from './rows-table.tsx'
import { RowsTable } from './rows-table.tsx'

const VIEWS = ['table', 'chart'] as const
type View = (typeof VIEWS)[number]

/** A query's rows as a table or as bars, with what a person may do with them beside the choice. */
export function QueryRows(props: { label: string; rows: Rows; actions?: ReactNode }) {
  const { label, rows } = props
  const { t } = useTranslation('explorer')
  const [view, setView] = useState<View>('table')
  const shape = chartShapeOf(rows.columns)
  return (
    <div className="flex min-w-0 flex-col gap-sm">
      <div className="flex flex-wrap items-center justify-between gap-md">
        <ToggleGroup
          aria-label={t('view.label')}
          className="w-auto"
          value={[view]}
          // Pressing the chosen one again leaves it chosen.
          onValueChange={([next]) => setView((now) => VIEWS.find((one) => one === next) ?? now)}
        >
          {VIEWS.map((one) => (
            <ToggleGroupItem key={one} value={one}>
              {t(`view.${one}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {props.actions && <div className="flex flex-wrap gap-md">{props.actions}</div>}
      </div>
      {view === 'table' && <RowsTable label={label} rows={rows} />}
      {view === 'chart' &&
        (shape.kind === 'BARS' ? (
          <Bars label={t('view.chart')} rows={rows} at={shape} />
        ) : (
          <Empty>{t('view.notDrawable')}</Empty>
        ))}
    </div>
  )
}
