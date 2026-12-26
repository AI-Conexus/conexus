import type { CompanyId } from '@conexus/hub-api'
import { RemedyButton } from '../../connectors/components/remedy-button.tsx'
import { remedyOf, standingOf } from '../../connectors/utils/connection-standing.ts'
import type { Source } from '../api/sources.ts'
import { useMay } from '../utils/member.ts'

/** What a fallen source asks of who manages copies: connect again, or copy again. */
export function SourceReconnect({ companyId, source }: { companyId: CompanyId; source: Source }) {
  const may = useMay()
  const { connection, entry } = source
  const remedy = remedyOf(standingOf(connection, source.lastRun))
  if (!may.manageCopies || remedy === null) return null
  return (
    <RemedyButton companyId={companyId} entry={entry} connection={connection} remedy={remedy} />
  )
}
