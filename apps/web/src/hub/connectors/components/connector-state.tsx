import type { Connection, ConnectorEntry, LakeRun } from '@conexus/contracts'
import { useTranslation } from 'react-i18next'
import { cn } from '../../../platform/cn.ts'
import { stateBadge } from '../utils/connection-sentences.ts'
import { standingOf, standingText } from '../utils/connection-standing.ts'

/** What one connector says of itself in this company: not on offer, its connection's state, or how it links. */
export function ConnectorState(props: {
  entry: ConnectorEntry
  connection: Connection | undefined
  /** The connection's last copy round, for who reads its tables. */
  lastRun: LakeRun | null | undefined
}) {
  const { t } = useTranslation('connectors')
  const { entry, connection } = props
  if (connection === undefined) {
    if (!entry.available) return <span className="text-text-2">{t('catalog.unavailable')}</span>
    return (
      <span className="text-text-2">
        {t(entry.auth === 'oauth2_code' ? 'catalog.signsIn' : 'catalog.asksKeys')}
      </span>
    )
  }
  const asked = standingText(standingOf(connection, props.lastRun), entry.auth)
  const badge = stateBadge(connection, entry.auth)
  return (
    <span className={cn(asked !== null && 'text-danger-text')}>
      {asked ?? badge?.text ?? t('catalog.linked')}
    </span>
  )
}
