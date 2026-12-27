import type { CompanyId } from '@conexus/contracts'
import { RemedyButton } from '../../connectors/components/remedy-button.tsx'
import { remedyOf, standingOf } from '../../connectors/utils/connection-standing.ts'
import type { Source } from '../api/sources.ts'
import { useMay } from '../utils/member.ts'

/** What a fallen source asks: connect again, or copy again; only who manages copies may. */
export function SourceReconnect({ companyId, source }: { companyId: CompanyId; source: Source }) {
  const may = useMay()
  const { connection, entry } = source
  const remedy = remedyOf(standingOf(connection, source.lastRun))
  if (remedy === null) return null
  return (
    <RemedyButton
      companyId={companyId}
      entry={entry}
      connection={connection}
      remedy={remedy}
      allowed={may.manageCopies}
    />
  )
}
