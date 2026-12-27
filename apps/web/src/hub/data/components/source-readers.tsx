import type { CompanyId, ConnectionId } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { sourceReadersQuery } from '../api/queries.ts'
import { readerText } from '../utils/read-sentences.ts'

/** "Quem leu o que vem daqui, nesta semana", on a source's page: a record of what people did, which only who reads the Registro is given (security S49). */
export function SourceReaders(props: { companyId: CompanyId; connectionId: ConnectionId }) {
  const { t } = useTranslation('data')
  const title = useId()
  const read = useQuery(sourceReadersQuery(props.companyId, props.connectionId))
  return (
    <section aria-labelledby={title} className="flex w-full flex-col gap-xs">
      <h2 id={title} className="font-medium text-label text-text-2">
        {t('source.readers.title')}
      </h2>
      {read.isPending && <Skeleton className="h-20 w-full" />}
      {read.isError && <ReadFailure text={t('reads.failed')} onRetry={() => void read.refetch()} />}
      {read.data?.length === 0 && (
        <p className="text-label text-text-2">{t('source.readers.none')}</p>
      )}
      {read.data !== undefined && read.data.length > 0 && (
        <ul className="flex flex-col gap-xs text-label">
          {[...read.data.entries()].map(([at, reader]) => (
            <li key={at} className="wrap-anywhere">
              {readerText(reader)}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
