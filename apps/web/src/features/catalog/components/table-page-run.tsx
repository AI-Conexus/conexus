import type { CompanyId } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { RefreshCwIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { sendLakeRun } from '../../connectors/api/lake-queries.ts'
import { useTreatedTables } from '../../transformation/api/queries.ts'
import { RunBar } from '../../transformation/components/run-bar.tsx'
import { useMay } from '../utils/member.ts'
import type { TableView } from './table-page-view.ts'

/**
 * Rodar agora of a Bronze table: a round of the copy of its connection, off while one is open (the
 * round copies every table of the connection), and the sentence of a refusal.
 */
export function RunCopy(props: { companyId: CompanyId; view: TableView }) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  const run = useMutation(sendLakeRun)
  const may = useMay()
  const bronze = view.bronze
  if (bronze === null || !may.manageCopies) return null
  const open = view.named.some((one) => one.lastRun?.outcome === 'RUNNING')
  return (
    <div className="flex flex-wrap items-center gap-md">
      <Button
        disabled={open || run.isPending}
        onClick={() =>
          run.mutate({ params: { companyId, connectionId: bronze.connection.id }, body: {} })
        }
      >
        <RefreshCwIcon aria-hidden="true" />
        {t('table.runNow')}
      </Button>
      {run.isError && (
        <Alert tone="danger" className="basis-full">
          {sentenceOf(run.error)}
        </Alert>
      )}
    </div>
  )
}

/** The treatment run, Rodar agora and Parar, for who approves: what rebuilds a treated table that failed. */
export function TreatedRun({ companyId }: { companyId: CompanyId }) {
  const may = useMay()
  const batch = useTreatedTables(companyId, may.approveTreatment).data?.lastRun ?? null
  if (!may.approveTreatment) return null
  return <RunBar companyId={companyId} run={batch} variant="primary" />
}
