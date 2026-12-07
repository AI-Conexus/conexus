import type { LakeTableProgress } from '@conexus/hub-api'
import { Badge } from '../../ui/badge.tsx'
import { runningText } from './lake-text.ts'

/** The badge of a table in an open round, the same in Dados and on the connection's page. */
export function RunningBadge({ progress }: { progress: LakeTableProgress | null }) {
  return (
    <Badge tone={progress?.state === 'FAILED' ? 'danger' : 'neutral'}>
      {runningText(progress)}
    </Badge>
  )
}
