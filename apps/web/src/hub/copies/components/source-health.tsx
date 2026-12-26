import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { HealthCard } from '../../../components/health-card.tsx'
import { LinkStage } from '../../../components/link-stage.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { ConnectorLogo } from '../../connectors/components/logo.tsx'
import type { ListedSource } from '../api/sources.ts'

/** The one system whose login was refused, above the others: nothing of it updates until then. */
export function SourceHealth({ source }: { source: ListedSource }) {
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
      actions={
        <Link
          from="/$company"
          to="/$company/data/sources/$connection"
          params={{ connection: connection.slug ?? connection.id }}
          className={buttonVariants()}
        >
          {t('sources.health.open')}
        </Link>
      }
    >
      {t(entry.lakeUnavailable === null ? 'sources.health.copies' : 'sources.health.live')}
    </HealthCard>
  )
}
