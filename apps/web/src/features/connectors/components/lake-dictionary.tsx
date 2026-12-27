import type { CompanyId, ConnectionId, LakeTablesOfConnection } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { whenOf } from '../../../platform/dates.ts'
import { sentenceOf } from '../../../platform/hub.ts'
import { sendLakeRefresh } from '../api/lake-queries.ts'
import { useMay } from '../utils/may.ts'

/**
 * Since when the list of the system's tables is the one shown, and the way to read it again: opening
 * the page never asks the system (card #2423).
 */
export function DictionaryAge(props: {
  companyId: CompanyId
  connectionId: ConnectionId
  system: string
  dictionary: NonNullable<LakeTablesOfConnection['dictionary']>
}) {
  const { t } = useTranslation('connectors')
  const may = useMay()
  const send = useMutation(sendLakeRefresh)
  const { readAt, reading } = props.dictionary
  const { companyId, connectionId, system } = props
  let age = t('lake.listNeverRead', { system })
  if (readAt !== null) age = t('lake.listReadAt', whenOf(readAt))
  return (
    <div className="flex flex-wrap items-center gap-md">
      <p role="status" className="text-text-2">
        {reading ? t('lake.listReading', { system }) : age}
      </p>
      {may.manageCopies && (
        <Button
          size="sm"
          disabled={reading || send.isPending}
          onClick={() => send.mutate({ params: { companyId, connectionId } })}
        >
          {t('lake.listRefresh')}
        </Button>
      )}
      {send.isError && (
        <Alert tone="danger" className="basis-full">
          {sentenceOf(send.error)}
        </Alert>
      )}
    </div>
  )
}
