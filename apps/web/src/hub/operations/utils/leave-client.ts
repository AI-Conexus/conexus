import type { CompanyId } from '@conexus/contracts'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { clientQuery } from '../api/queries.ts'

/** What a client's page does once the client is gone, deleted now or before: leave; the list's loader reads it fresh (step 5). */
export function useLeaveClient(companyId: CompanyId) {
  const router = useRouter()
  const queryClient = useQueryClient()
  return async function leave(notice: 'deleted' | 'gone') {
    await router.navigate({ to: '/operations/clients', search: { notice } })
    queryClient.removeQueries({ queryKey: clientQuery(companyId).queryKey })
  }
}
