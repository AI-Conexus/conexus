import type { CompanyId, LakeTablesOfConnection } from '@conexus/contracts'
import { LAKE_REFUSED_LOGIN_CODES } from '@conexus/contracts'
import { useTranslation } from 'react-i18next'
import { Alert, AlertBox } from '../../../components/ui/alert.tsx'
import { whenOf } from '../../../platform/dates.ts'
import { reauthText } from '../../connectors/utils/connection-sentences.ts'
import { standingOf, standingText } from '../../connectors/utils/connection-standing.ts'
import {
  labelOf,
  lakeAnswerText,
  stoppedRunText,
} from '../../connectors/utils/lake-run-sentences.ts'
import type { Source } from '../api/sources.ts'
import { useMay } from '../utils/member.ts'
import { isFallen } from '../utils/source-state.ts'
import { SourceReconnect } from './source-reconnect.tsx'

/** The marked tables as the failure's sentences read them. */
function markedOf(lake: LakeTablesOfConnection | undefined) {
  return (lake?.tables ?? []).flatMap(({ label, copy }) =>
    copy.kind === 'MARKED' ? [{ name: copy.name, label, lastRun: copy.lastRun }] : [],
  )
}

/**
 * The strip of a source that fell (capture `r2-fonte-a-falha`): what happened, why, and the way
 * back. Nothing for a source that did not fall. It takes the source and its copy, not the page.
 */
export function SourceFailure(props: {
  companyId: CompanyId
  source: Source
  lake: LakeTablesOfConnection | undefined
}) {
  const { t } = useTranslation('copies')
  const may = useMay()
  const { source, lake } = props
  const { connection, entry, lastRun } = source
  if (!isFallen(source)) return null
  const standing = standingOf(connection, lastRun)
  const tables = markedOf(lake)
  const failed = tables.flatMap((table) =>
    table.lastRun?.outcome === 'ERROR' ? [table.lastRun.endedAt] : [],
  )
  // A refused source fell when it was refused, not when a later round recorded it (card #2424).
  const since = standing.kind === 'REFUSED' ? standing.since : null
  const endedAt = failed.toSorted().at(-1)
  const said =
    endedAt === undefined
      ? standingText(standing, entry.auth)
      : t('overview.systemFailed', {
          count: failed.length,
          system: connection.name,
          ...whenOf(since ?? endedAt),
        })
  const fell = lastRun?.outcome === 'ERROR' ? lastRun : null
  // A refused connection whose last copy did not fall on the login says what its own page says.
  const refusedElsewhere =
    standing.kind === 'REFUSED' && !LAKE_REFUSED_LOGIN_CODES.some((code) => code === fell?.code)
  const why = refusedElsewhere
    ? reauthText(entry.name, entry.auth, may.manageCopies)
    : fell &&
      [
        stoppedRunText(fell, entry.name, {
          label: labelOf(fell, tables),
          weekly: (lake?.nextFull ?? null) !== null,
        }),
        lakeAnswerText(fell),
      ]
        .filter((part) => part !== null)
        .join(' ')
  return (
    <AlertBox>
      <div className="flex min-w-0 flex-1 basis-64 flex-col gap-xs">
        <Alert tone="danger">{said}</Alert>
        {why && <p className="text-label text-text-2">{why}</p>}
      </div>
      <SourceReconnect companyId={props.companyId} source={source} />
    </AlertBox>
  )
}
