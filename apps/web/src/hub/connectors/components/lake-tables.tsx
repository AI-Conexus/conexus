import type {
  CompanyId,
  Connection,
  ConnectorEntry,
  LakeTablesOfConnection,
  LocalizedText,
} from '@conexus/hub-api'
import type { UseQueryResult } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SectionTitle } from '../../../components/list.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Notice } from '../../../components/ui/notice.tsx'
import { sentenceOf, sentenceOfCode } from '../../../platform/hub.ts'
import { discoveryFailureText, notServedText } from '../utils/lake-run-sentences.ts'
import { useMay } from '../utils/may.ts'
import { CopiedTables } from './lake-copied.tsx'
import { LinkWindow } from './link-window.tsx'

type Lake = LakeTablesOfConnection

/** A connection with no copy: what it says, and the window that picks up at "O que copiar" (T.33). */
function NoCopy(props: {
  companyId: CompanyId
  connection: Connection
  entry: ConnectorEntry
  lake: Lake
}) {
  const { t } = useTranslation('connectors')
  const [choosing, setChoosing] = useState(false)
  const may = useMay()
  const notReady = props.lake.lake.kind === 'NOT_READY'
  // A database with no table has nothing to choose from: it has not been read, or the read failed.
  const discovery = props.connection.database?.discovery
  const unread = props.lake.tables.length === 0 ? discovery : undefined
  return (
    <section aria-label={t('lake.tables')} className="flex flex-col gap-md">
      <SectionTitle>{t('lake.tables')}</SectionTitle>
      <p className="font-medium">{t('lake.nothingCopied')}</p>
      {notReady ? (
        <p className="max-w-message text-text-2">{sentenceOfCode('COPY_LAKE_NOT_READY')}</p>
      ) : (
        <p className="max-w-message text-text-2">
          {may.manageCopies
            ? t('lake.chooseLead', { system: props.entry.name })
            : t('lake.rowsStay')}
        </p>
      )}
      {!notReady && (
        <div className="flex flex-col items-start gap-sm">
          <Button
            variant="primary"
            disabled={!may.manageCopies || unread !== undefined}
            onClick={() => setChoosing(true)}
          >
            {t('lake.chooseWhat')}
          </Button>
          {unread !== undefined && (
            <p className="max-w-message text-text-2">
              {unread.kind === 'FAILED'
                ? discoveryFailureText(unread.code, props.entry.name)
                : t(unread.kind === 'RUNNING' ? 'database.reading' : 'database.noTables')}
            </p>
          )}
          {!may.manageCopies && (
            <p className="max-w-message text-text-2">{t('lake.onlyCopyManager')}</p>
          )}
        </div>
      )}
      {choosing && (
        <LinkWindow
          companyId={props.companyId}
          entry={props.entry}
          connections={[]}
          resume={{ connection: props.connection, lake: props.lake }}
          onClose={() => setChoosing(false)}
        />
      )}
    </section>
  )
}

/** A source the copy cannot read, with no copy: the notice, and nothing to choose or run. */
function NotServed(props: { reason: LocalizedText }) {
  const { t } = useTranslation('connectors')
  return (
    <section aria-label={t('lake.tables')} className="flex flex-col gap-md">
      <SectionTitle>{t('lake.tables')}</SectionTitle>
      <div className="max-w-message">
        <Notice>{notServedText(props.reason)}</Notice>
      </div>
    </section>
  )
}

/**
 * The Tables tab of a connection that copies into the lake. It reads the tables the kit
 * declares with the lake's marks, and shows what a connection with no copy, a copy and a lake not
 * ready each say.
 */
export function LakeTables(props: {
  companyId: CompanyId
  connection: Connection
  entry: ConnectorEntry
  read: UseQueryResult<Lake>
}) {
  const { t } = useTranslation('connectors')
  const may = useMay()
  const { read } = props
  if (read.isError)
    return <ReadFailure text={sentenceOf(read.error)} onRetry={() => void read.refetch()} />
  if (read.data === undefined) {
    return (
      <p role="status" className="text-text-2">
        {t('pick.readingDictionary', { name: props.entry.name })}
      </p>
    )
  }
  const lake = read.data
  if (!lake.tables.some((one) => one.copy.kind === 'MARKED')) {
    if (lake.lake.kind === 'NOT_SERVED') return <NotServed reason={lake.lake.reason} />
    return (
      <NoCopy
        companyId={props.companyId}
        connection={props.connection}
        entry={props.entry}
        lake={lake}
      />
    )
  }
  return (
    <CopiedTables
      companyId={props.companyId}
      connectionId={props.connection.id}
      entry={props.entry}
      lake={lake}
      readAt={read.dataUpdatedAt}
      editable={may.manageCopies}
    />
  )
}
