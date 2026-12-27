import type { CompanyId, LakeCatalog } from '@conexus/contracts'
import type { UseQueryResult } from '@tanstack/react-query'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { WHILE_RUNNING } from '../../../platform/follow-run.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { datedByRefusal } from '../../connectors/utils/connection-standing.ts'
import { isOpen, useTreatedTables } from '../../transformation/api/queries.ts'
import { lakeCatalogQuery } from '../api/lake-queries.ts'
import { useMay } from '../utils/member.ts'

/**
 * The lake catalog for a screen that shows Prata and Ouro. The catalog says nothing of treatment
 * runs, so who reads them follows the treated tables too: the catalog is read every 5 s while a run
 * is open, and once more when its end is read. A refused connection's tables are dated by the
 * refusal.
 */
export function useLakeCatalog(companyId: CompanyId): UseQueryResult<LakeCatalog> {
  const run = useTreatedTables(companyId, useMay().proposeTreatment).data?.lastRun
  const open = isOpen(run ?? null)
  const query = lakeCatalogQuery(companyId)
  const connections = useQuery(connectionsQuery(companyId)).data?.connections
  const catalog = useQuery({
    ...query,
    ...(open ? { refetchInterval: WHILE_RUNNING } : {}),
    select: (data) => datedByRefusal(data, connections ?? []),
  })
  // Undefined while the runs are unread; a later end time is a run that opened and closed unseen.
  const state = run === undefined ? undefined : run === null || isOpen(run) ? run?.state : run.at
  const seen = useRef(state)
  const { refetch } = catalog
  useEffect(() => {
    if (seen.current !== undefined && seen.current !== state) void refetch()
    seen.current = state
  }, [state, refetch])
  return catalog
}
