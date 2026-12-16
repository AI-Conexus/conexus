import type { LakeTableSummary } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { GridSelection } from '../../../components/data-grid.tsx'
import { count } from '../../../platform/dates.ts'
import { freshnessText } from '../../../platform/freshness.ts'
import { i18n } from '../../../platform/i18n.ts'
import { intervalText, modeText } from '../../connectors/utils/lake-run-sentences.ts'
import { sinceOfTableText } from '../../connectors/utils/lake-sentences.ts'
import { NO_VALUE } from '../utils/copied-table-sentences.ts'
import { useMay } from '../utils/member.ts'
import { whenText } from './lake-state.tsx'
import type { TableView } from './table-page-view.ts'

/** One fact of the panel: its label at the left and its value at the right, both wrapping in the narrow column. */
function Row(props: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-md border-line border-b py-sm last:border-b-0">
      <dt className="shrink-0 text-text-2">{props.label}</dt>
      <dd className="min-w-0 text-right wrap-anywhere">{props.children}</dd>
    </div>
  )
}

/** When the copy reads the table next: by hand only, its retry when that comes first, or its time. */
function nextText(table: LakeTableSummary): string {
  if (table.interval === 'MANUAL') return i18n.t('copies:manualNext')
  const retry = table.lastRun?.outcome === 'ERROR' ? table.lastRun.retryAt : null
  if (retry !== null && (table.next === null || retry <= table.next)) {
    return i18n.t('copies:retryNext', { when: whenText(retry) })
  }
  return table.next === null ? NO_VALUE : whenText(table.next)
}

/** The copy that brings a Bronze table: its system, when it runs and how it reads. */
function Source(props: { table: LakeTableSummary; system: string; last: ReactNode }) {
  const { t } = useTranslation(['copies', 'connectors'])
  const { table } = props
  return (
    <section aria-label={t('table.source')} className="flex flex-col gap-sm">
      <h3 className="font-medium text-label text-text-2">{t('table.source')}</h3>
      <div className="flex flex-col gap-xs rounded-card border border-line p-md">
        <p className="font-medium">{props.system}</p>
        <dl className="flex flex-col">
          <Row label={t('table.trigger')}>{intervalText(table.interval)}</Row>
          <Row label={t('table.lastRun')}>{props.last}</Row>
          <Row label={t('table.nextRun')}>{nextText(table)}</Row>
          <Row label={t('fact.origin')}>
            <span className="font-mono text-fact">{table.source}</span>
          </Row>
          <Row label={t('fact.connection')}>{table.connection.name}</Row>
          <Row label={t('fact.mode')}>{modeText(table.mode)}</Row>
          <Row label={t('fact.start')}>
            {table.startDate === null
              ? t('connectors:since.wholeHistory')
              : sinceOfTableText(table.startDate)}
          </Row>
          <Row label={t('fact.history')}>{t('noHistory')}</Row>
        </dl>
      </div>
    </section>
  )
}

/** The cell chosen in the grid, and its whole row field by field. */
function Chosen({ selection }: { selection: GridSelection }) {
  const { t } = useTranslation(['copies', 'common'])
  return (
    <section className="flex flex-col gap-sm">
      <p className="font-medium">
        {t('table.cell', {
          row: selection.row,
          column: selection.column,
          value: selection.value ?? t('common:grid.null'),
        })}
      </p>
      <h3 className="text-text-2">{t('table.record', { row: selection.row })}</h3>
      <dl className="flex flex-col">
        {selection.columns.map((column, at) => (
          <Row key={column} label={column}>
            {selection.record[at] ?? (
              <span className="text-text-2 italic">{t('common:grid.null')}</span>
            )}
          </Row>
        ))}
      </dl>
    </section>
  )
}

export function PanelBody(props: {
  view: TableView
  selection: GridSelection | null
  onRuns: () => void
}) {
  const { t } = useTranslation('copies')
  const { view, selection } = props
  const may = useMay()
  const last = (
    <button
      type="button"
      className="cursor-pointer text-right underline-offset-2 hover:underline"
      onClick={props.onRuns}
    >
      {freshnessText(view.freshness)}
    </button>
  )
  return (
    <div className="flex flex-col gap-lg">
      <section aria-label={t('table.details')} className="flex flex-col gap-sm">
        <h3 className="font-medium text-label text-text-2">{t('table.details')}</h3>
        <dl className="flex flex-col">
          <Row label={t('table.rows')}>
            <span className="tabular-nums">
              {view.total === null ? NO_VALUE : count(view.total)}
            </span>
          </Row>
          <Row label={t('table.updated')}>
            <span className="tabular-nums">
              {view.writtenAt === null ? NO_VALUE : whenText(view.writtenAt)}
            </span>
          </Row>
          {view.bronze === null && <Row label={t('table.lastRun')}>{last}</Row>}
          {view.generatedBy !== null && (
            <Row label={t('table.generatedByLabel')}>{view.generatedBy}</Row>
          )}
        </dl>
      </section>
      {view.bronze !== null && (
        <Source table={view.bronze} system={view.system ?? NO_VALUE} last={last} />
      )}
      {selection !== null && <Chosen selection={selection} />}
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
