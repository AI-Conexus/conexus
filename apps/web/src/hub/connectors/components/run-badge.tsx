import type { LakeRun, LakeTableProgress } from '@conexus/hub-api'
import { Badge } from '../../../components/ui/badge.tsx'
import { i18n } from '../../../platform/i18n.ts'
import { runningText } from '../utils/lake-sentences.ts'

/** The badge of a table in an open round, the same in Dados and on the connection's page. */
export function RunningBadge({ progress }: { progress: LakeTableProgress | null }) {
  return (
    <Badge tone={progress?.state === 'FAILED' ? 'danger' : 'neutral'}>
      {runningText(progress)}
    </Badge>
  )
}

/** How a round stands: where its table is while it runs, else up to date, with an error or interrupted. */
export function RunBadge({ run }: { run: LakeRun | null }) {
  if (run === null) return null
  switch (run.outcome) {
    case 'RUNNING':
      return <RunningBadge progress={run.progress} />
    case 'COMPLETE':
      return <Badge tone="success">{i18n.t('connectors:run.upToDate')}</Badge>
    case 'ERROR':
      return <Badge tone="danger">{i18n.t('connectors:run.withError')}</Badge>
    case 'INTERRUPTED':
      return <Badge>{i18n.t('connectors:run.interrupted')}</Badge>
    default:
      return run satisfies never
  }
}

/** A marked table the source does not have, in the place of its round's state. */
export function MissingBadge() {
  return <Badge>{i18n.t('connectors:missingBadge')}</Badge>
}
