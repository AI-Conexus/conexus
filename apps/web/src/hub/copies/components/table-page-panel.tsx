import type { LakeTableSummary } from '@conexus/contracts'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { GridSelection } from '../../../components/data-grid.tsx'
import { PanelFact, PanelFactButton } from '../../../components/side-panel.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { quietLink } from '../../../components/ui/button.tsx'
import { count, createdOn, sizeOf } from '../../../platform/dates.ts'
import { freshnessText } from '../../../platform/freshness.ts'
import { i18n } from '../../../platform/i18n.ts'
import { intervalText, modeText } from '../../connectors/utils/lake-run-sentences.ts'
import { sinceOfTableText } from '../../connectors/utils/lake-sentences.ts'
import { NO_VALUE } from '../utils/copied-table-sentences.ts'
import { useMay } from '../utils/member.ts'
import { whenText } from './lake-state.tsx'
import type { TableView } from './table-page-view.ts'

/** A group of facts in its own white card. */
const CARD = 'rounded-object border border-transparent bg-raised px-md py-xs shadow-1'

/** When the copy reads the table next: by hand only, its retry when that comes first, or its time. */
function nextText(table: LakeTableSummary): string {
  if (table.interval === 'MANUAL') return i18n.t('copies:manualNext')
  const retry = table.lastRun?.outcome === 'ERROR' ? table.lastRun.retryAt : null
  if (retry !== null && (table.next === null || retry <= table.next)) {
    return i18n.t('copies:retryNext', { when: whenText(retry) })
  }
  return table.next === null ? NO_VALUE : whenText(table.next)
}

/** "12/11, por Marina"; the day alone when no person was recorded. */
function createdText(created: TableView['created']): string {
  if (created === null) return NO_VALUE
  const day = createdOn(created.at, new Date())
  return created.by === null
    ? day
    : i18n.t('copies:table.createdBy', { day, name: created.by.name })
}

/** The copy that brings a Bronze table: its system, when it runs and how it reads. */
function Source(props: { table: LakeTableSummary; system: string; last: ReactNode }) {
  const { t } = useTranslation(['copies', 'connectors'])
  const { table } = props
  return (
    <section aria-label={t('table.source')} className="flex flex-col gap-sm">
      <h3 className="font-medium text-label text-text-2">{t('table.source')}</h3>
      <div className={`flex flex-col gap-xs ${CARD}`}>
        <p className="pt-xs font-medium">{props.system}</p>
        <dl className="flex flex-col">
          <PanelFact label={t('table.trigger')}>{intervalText(table.interval)}</PanelFact>
          <PanelFact label={t('table.lastRun')}>{props.last}</PanelFact>
          <PanelFact label={t('table.nextRun')}>{nextText(table)}</PanelFact>
          <PanelFact label={t('fact.origin')}>
            <span className="font-mono text-fact">{table.source}</span>
          </PanelFact>
          <PanelFact label={t('fact.connection')}>{table.connection.name}</PanelFact>
          <PanelFact label={t('fact.mode')}>{modeText(table.mode)}</PanelFact>
          <PanelFact label={t('fact.start')}>
            {table.startDate === null
              ? t('connectors:since.wholeHistory')
              : sinceOfTableText(table.startDate)}
          </PanelFact>
          <PanelFact label={t('fact.history')}>{t('noHistory')}</PanelFact>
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
      <dl className={`flex flex-col ${CARD}`}>
        {selection.columns.map((column, at) => (
          <PanelFact key={column} label={column}>
            {selection.record[at] ?? (
              <span className="text-text-2 italic">{t('common:grid.null')}</span>
            )}
          </PanelFact>
        ))}
      </dl>
    </section>
  )
}

export function PanelBody(props: {
  view: TableView
  selection: GridSelection | null
  onRuns: () => void
  unread: (() => void) | null
}) {
  const { t } = useTranslation('copies')
  const { view, selection } = props
  const may = useMay()
  const last = (
    <PanelFactButton onClick={props.onRuns}>{freshnessText(view.freshness)}</PanelFactButton>
  )
  return (
    <div className="flex flex-col gap-md">
      <section aria-label={t('table.details')} className="flex flex-col gap-sm">
        <dl className={`flex flex-col ${CARD}`}>
          <PanelFact label={t('table.rows')}>
            <span className="tabular-nums">
              {view.total === null ? NO_VALUE : count(view.total)}
            </span>
          </PanelFact>
          <PanelFact label={t('table.size')}>
            <span className="tabular-nums">
              {view.bytes === null ? NO_VALUE : sizeOf(view.bytes)}
            </span>
          </PanelFact>
          <PanelFact label={t('table.updated')}>
            <span className="tabular-nums">
              {view.writtenAt === null ? NO_VALUE : whenText(view.writtenAt)}
            </span>
          </PanelFact>
          <PanelFact label={t('table.created')}>
            <span className="tabular-nums">{createdText(view.created)}</span>
          </PanelFact>
        </dl>
        {view.layer !== 'bronze' && (
          <dl className={`flex flex-col ${CARD}`}>
            <PanelFact label={t('table.lastRun')}>{last}</PanelFact>
            {view.generatedBy !== null && (
              <PanelFact label={t('table.generatedByLabel')}>{view.generatedBy}</PanelFact>
            )}
          </dl>
        )}
      </section>
      {props.unread !== null && <ReadFailure text={t('catalogFailed')} onRetry={props.unread} />}
      {view.bronze !== null && (
        <Source table={view.bronze} system={view.system ?? NO_VALUE} last={last} />
      )}
      {selection !== null && <Chosen selection={selection} />}
      {may.readDataReads && (
        <Link
          from="/$company"
          to="/$company/settings/data-reads"
          search={{ table: view.sqlName }}
          className={quietLink}
        >
          {t('table.readsOfTable')}
        </Link>
      )}
    </div>
  )
}
