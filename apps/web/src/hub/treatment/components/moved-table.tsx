import type { CompanyId, LakeTableName } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { Navigate, useSearch } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { HubFailure, sentenceOf } from '../../../platform/hub.ts'
import { movedTableQuery } from '../api/queries.ts'

/**
 * What a Prata or Ouro address shows when no table of the company has the name: a move may have
 * renamed the table it named, and the Hub says what the table is called now (#2136), so the address
 * goes there; a name the Hub does not know either is `missing`.
 */
export function Moved(props: {
  companyId: CompanyId
  layer: 'silver' | 'gold'
  table: LakeTableName
  missing: ReactNode
  /** The address is a treatment's, so the renamed table opens there, not on its table page. */
  treatment?: boolean
}) {
  const { companyId, layer, table } = props
  const search = useSearch({ strict: false })
  const moved = useQuery(movedTableQuery(companyId, layer, table))
  if (moved.isPending) return <Skeleton className="h-24 w-full" />
  if (moved.isSuccess && props.treatment === true) {
    return (
      <Navigate
        from="/$company"
        to="/$company/data/treatments/$name"
        params={(current) => ({ ...current, name: moved.data.name })}
        replace
      />
    )
  }
  if (moved.isSuccess) {
    return (
      <Navigate
        from="/$company/data/$layer/$table"
        to="/$company/data/$layer/$table"
        params={(current) => ({ ...current, table: moved.data.name })}
        search={search}
        replace
      />
    )
  }
  if (moved.error instanceof HubFailure && moved.error.code === 'NOT_FOUND') return props.missing
  return <ReadFailure text={sentenceOf(moved.error)} onRetry={() => void moved.refetch()} />
}
