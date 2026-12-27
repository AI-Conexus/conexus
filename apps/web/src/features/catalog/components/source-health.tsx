import type { CompanyId } from '@conexus/contracts'
import { useTranslation } from 'react-i18next'
import { HealthCard } from '../../../components/health-card.tsx'
import { LinkStage } from '../../../components/link-stage.tsx'
import { ConnectorLogo } from '../../connectors/components/logo.tsx'
import type { ListedSource } from '../api/sources.ts'
import { SourceReconnect } from './source-reconnect.tsx'

/** The one system whose login was refused, above the others: nothing of it updates until then. */
export function SourceHealth({
  companyId,
  source,
}: {
  companyId: CompanyId
  source: ListedSource
}) {
  const { t } = useTranslation('copies')
  const { connection, entry } = source
  return (
    <HealthCard
      stage={
        <LinkStage
          size="small"
          system={<ConnectorLogo entry={entry} small />}
          state="broken"
          label={connection.name}
        />
      }
      title={t('sources.health.title', { name: connection.name })}
      actions={<SourceReconnect companyId={companyId} source={source} />}
    >
      {t(entry.lakeUnavailable === null ? 'sources.health.copies' : 'sources.health.live')}
    </HealthCard>
  )
}
