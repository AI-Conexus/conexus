import type { CompanyId, LakeCatalog } from '@conexus/hub-api'
import type { UseQueryResult } from '@tanstack/react-query'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { WHILE_RUNNING } from '../../../platform/follow-run.ts'
import { isOpen, useTreatedTables } from '../../treatment/api/queries.ts'
import { lakeCatalogQuery } from '../api/lake-queries.ts'
import { useMay } from '../utils/member.ts'

/**
 * The lake catalog for a screen that shows Prata and Ouro. The catalog says nothing of treatment
 * runs, so who reads them follows the treated tables too: the catalog is read every 5 s while a run
 * is open, and once more when its end is read.
 */
export function useLakeCatalog(companyId: CompanyId): UseQueryResult<LakeCatalog> {
  const run = useTreatedTables(companyId, useMay().proposeTreatment).data?.lastRun
  const open = isOpen(run ?? null)
  const query = lakeCatalogQuery(companyId)
  const catalog = useQuery(open ? { ...query, refetchInterval: WHILE_RUNNING } : query)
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
