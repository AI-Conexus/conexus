import type { CompanyRecord } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { HubFailure, sentenceOf } from '../../../lib/hub.ts'
import { sendDeletion } from '../api/queries.ts'
import { useLeaveCompany } from '../utils/leave-company.ts'

/**
 * A company the Central started to delete and the company's database kept from finishing: the same
 * request with the same body resumes it, with no name to type again (step 7, P3).
 */
export function FinishDeletion({ company }: { company: CompanyRecord }) {
  const { t } = useTranslation('operations')
  const send = useMutation(sendDeletion)
  const leave = useLeaveCompany(company.companyId)

  async function finish() {
    try {
      await send.mutateAsync({
        params: { companyId: company.companyId },
        body: { name: company.name, revision: company.revision },
      })
      await leave('deleted')
    } catch (error) {
      if (error instanceof HubFailure && error.code === 'NOT_FOUND') await leave('gone')
    }
  }

  return (
    <div className="flex flex-col items-start gap-md">
      <p role="status">{t('finish.inProgress')}</p>
      <Button variant="danger" disabled={send.isPending} onClick={() => void finish()}>
        {send.isPending ? t('finish.finishing') : t('finish.retry')}
      </Button>
      {send.isError && <Alert tone="danger">{sentenceOf(send.error)}</Alert>}
    </div>
  )
}
