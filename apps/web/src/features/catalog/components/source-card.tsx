import type { CompanyId, LakeTableSummary } from '@conexus/contracts'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { SystemCard, systemCardLink } from '../../../components/system-card.tsx'
import { cn } from '../../../platform/cn.ts'
import { count } from '../../../platform/dates.ts'
import { textOf } from '../../../platform/i18n.ts'
import { ConnectorLogo } from '../../connectors/components/logo.tsx'
import { stateBadge } from '../../connectors/utils/connection-sentences.ts'
import { everyText } from '../../connectors/utils/lake-run-sentences.ts'
import type { ListedSource } from '../api/sources.ts'
import { isFallen, sourceStateText } from '../utils/source-state.ts'
import { SourceReconnect } from './source-reconnect.tsx'

/** One linked system: what it holds in Dados, or what it is read for, and how it is doing. */
export function SourceCard(props: {
  companyId: CompanyId
  source: ListedSource
  written: number | undefined
  interval: LakeTableSummary['interval'] | undefined
}) {
  const { t } = useTranslation('copies')
  const { source, interval, written } = props
  const { connection, entry } = source
  const tables = source.tables?.length
  // A system the lake cannot copy is read when an app or an agent asks.
  const live = entry.lakeUnavailable !== null
  const state = sourceStateText(source)
  const copy = [
    tables === undefined ? null : t('sources.tables', { count: tables }),
    interval === undefined ? null : everyText(interval),
    written === undefined ? null : t('sources.rows', { count: written, rows: count(written) }),
  ].filter((part) => part !== null)
  return (
    <SystemCard
      logo={<ConnectorLogo entry={entry} />}
      name={
        <Link
          from="/$company"
          to="/$company/data/sources/$connection"
          params={{ connection: connection.slug ?? connection.id }}
          className={systemCardLink}
        >
          {connection.name}
        </Link>
      }
      type={connection.name === entry.name ? textOf(entry.category.label) : entry.name}
      {...(live && { tags: entry.subjects.map((subject) => textOf(subject.label)) })}
      state={
        <span className={cn(isFallen(source) && 'text-danger-text')}>
          {state ?? (live ? t('sources.readLive') : stateBadge(connection, entry.auth)?.text)}
        </span>
      }
      action={<SourceReconnect companyId={props.companyId} source={source} />}
    >
      {copy.length > 0 ? (
        <p className="flex flex-wrap gap-x-md text-text-2">
          {copy.map((part) => (
            <span key={part}>{part}</span>
          ))}
        </p>
      ) : undefined}
    </SystemCard>
  )
}
