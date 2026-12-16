import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import type { GridSelection } from '../../../components/data-grid.tsx'
import { Fact } from '../../../components/fact.tsx'
import { freshnessText } from '../../../platform/freshness.ts'
import { useMay } from '../utils/member.ts'
import type { TableView } from './table-page-view.ts'

export function PanelBody(props: {
  view: TableView
  selection: GridSelection | null
  onRuns: () => void
}) {
  const { t } = useTranslation('copies')
  const { view, selection } = props
  const may = useMay()
  return (
    <div className="flex flex-col gap-md">
      <dl className="flex flex-col">
        <Fact label={t('table.lastRun')}>
          <button
            type="button"
            className="underline-offset-2 hover:underline"
            onClick={props.onRuns}
          >
            {freshnessText(view.freshness)}
          </button>
        </Fact>
        {view.bronze !== null && (
          <>
            <Fact label={t('table.source')}>
              <span className="font-mono text-fact">{view.bronze.source}</span>
            </Fact>
            <Fact label={t('table.connection')}>{view.bronze.connection.name}</Fact>
          </>
        )}
        {view.generatedBy !== null && (
          <Fact label={t('table.generatedByLabel')}>{view.generatedBy}</Fact>
        )}
      </dl>
      {selection !== null && (
        <section className="flex flex-col gap-sm">
          <p className="font-medium">
            {t('table.cell', {
              row: selection.row,
              column: selection.column,
              value: selection.value ?? t('table.null'),
            })}
          </p>
          <h3 className="text-text-2">{t('table.record', { row: selection.row })}</h3>
          <dl className="flex flex-col">
            {selection.columns.map((column, at) => (
              <Fact key={column} label={column}>
                {selection.record[at] ?? <span className="italic">{t('table.null')}</span>}
              </Fact>
            ))}
          </dl>
        </section>
      )}
      {may.readDataReads && (
        <Link
          from="/$company"
          to="/$company/settings/data-reads"
          search={{ table: view.sqlName }}
          className="underline-offset-2 hover:underline"
        >
          {t('table.readsOfTable')}
        </Link>
      )}
    </div>
  )
}
