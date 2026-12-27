import type {
  CompanyId,
  Connection,
  ConnectorEntry,
  LakeTablesOfConnection,
  LocalizedText,
} from '@conexus/contracts'
import type { UseQueryResult } from '@tanstack/react-query'
import { useSuspenseQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SeenNotice } from '../../../components/changed-notice.tsx'
import { SectionTitle } from '../../../components/list.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Notice } from '../../../components/ui/notice.tsx'
import { sentenceOf, sentenceOfCode } from '../../../platform/hub.ts'
import { textOf } from '../../../platform/i18n.ts'
import { connectionsQuery } from '../api/queries.ts'
import { useCopyEdit } from '../hooks/use-copy-edit.ts'
import { notServedText } from '../utils/lake-run-sentences.ts'
import { useMay } from '../utils/may.ts'
import { CopiedTables } from './lake-copied.tsx'
import { DictionaryAge } from './lake-dictionary.tsx'
import { ChooseFilesButton } from './link-dialog.tsx'
import { LinkWindow } from './link-window.tsx'

type Lake = LakeTablesOfConnection

/** A connection with no copy: what it says, and the way into the window at "O que copiar" (T.33). */
function NoCopy(props: {
  companyId: CompanyId
  connection: Connection
  entry: ConnectorEntry
  lake: Lake
  onChoose: () => void
}) {
  const { t } = useTranslation('connectors')
  const may = useMay()
  const notReady = props.lake.lake.kind === 'NOT_READY'
  // A database with no table has nothing to choose from: it has not been read, or the read failed.
  const discovery = props.connection.database?.discovery
  const unread = props.lake.tables.length === 0 ? discovery : undefined
  const own = props.lake.tables.length === 0 ? props.lake.account : undefined
  return (
    <section aria-label={t('lake.tables')} className="flex flex-col gap-md">
      <SectionTitle>{t('lake.tables')}</SectionTitle>
      <p className="font-medium">{t('lake.nothingCopied')}</p>
      {notReady ? (
        <p className="max-w-message text-text-2">{sentenceOfCode('COPY_LAKE_NOT_READY')}</p>
      ) : own !== undefined ? (
        <NoneOfTheAccount {...props} listed={own === 'LISTED'} />
      ) : (
        <p className="max-w-message text-text-2">
          {may.manageCopies
            ? t('lake.chooseLead', { system: props.entry.name })
            : t('lake.rowsStay')}
        </p>
      )}
      {!notReady && own === undefined && (
        <div className="flex flex-col items-start gap-sm">
          <Button
            variant="primary"
            disabled={!may.manageCopies || unread !== undefined}
            onClick={props.onChoose}
          >
            {t('lake.chooseWhat')}
          </Button>
          {/* A round running or failed is said at the top of the page (`DiscoveryState`). */}
          {unread?.kind === 'IDLE' && (
            <p className="max-w-message text-text-2">{t('database.noTables')}</p>
          )}
          {!may.manageCopies && (
            <p className="max-w-message text-text-2">{t('lake.onlyCopyManager')}</p>
          )}
        </div>
      )}
    </section>
  )
}

/**
 * An account with tables of its own and none listed: nothing was picked, so the way is the picker,
 * or the source did not answer.
 */
function NoneOfTheAccount(props: {
  companyId: CompanyId
  connection: Connection
  entry: ConnectorEntry
  listed: boolean
}) {
  const { t } = useTranslation('connectors')
  const { mayManage } = useSuspenseQuery(connectionsQuery(props.companyId)).data
  const { entry } = props
  if (!props.listed) {
    return (
      <div className="max-w-message">
        <Notice>{t('lake.accountUnanswered', { name: entry.name })}</Notice>
      </div>
    )
  }
  return (
    <div className="flex flex-col items-start gap-sm">
      <p className="max-w-message text-text-2">
        {entry.filePick ? textOf(entry.filePick.none) : t('pick.noneFound')}
      </p>
      <ChooseFilesButton
        companyId={props.companyId}
        entry={entry}
        connection={props.connection}
        variant="primary"
        allowed={mayManage}
      />
    </div>
  )
}

/** Choosing more of an account's files, beside the tables it changes; with none chosen, the empty state offers it. */
function ChooseMore(props: TabProps & { lake: Lake }) {
  const { mayManage } = useSuspenseQuery(connectionsQuery(props.companyId)).data
  const { connection, lake } = props
  const offeredBelow = lake.tables.length === 0 && lake.account === 'LISTED'
  // A refused login already offers "Conectar de novo", which goes to the picker too.
  const closed = connection.state === 'NEEDS_REAUTH' || connection.state === 'REMOVING'
  if (offeredBelow || closed || props.entry.filePick === undefined) return null
  return (
    <div className="flex justify-end">
      <ChooseFilesButton
        companyId={props.companyId}
        entry={props.entry}
        connection={connection}
        allowed={mayManage}
      />
    </div>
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

type TabProps = Readonly<{
  companyId: CompanyId
  connection: Connection
  entry: ConnectorEntry
}>

/**
 * What the tab shows of a lake it read: the copy, or what a connection with none says. What the
 * person edits is held here, above that choice: someone else unmarking the last table takes the
 * form away, and what was changed in it is said, not dropped (card #2426).
 */
function TablesOf(props: TabProps & { lake: Lake; readAt: number; onChoose: () => void }) {
  const { t } = useTranslation('connectors')
  const may = useMay()
  const { lake, companyId, entry } = props
  const copying = lake.tables.some((one) => one.copy.kind === 'MARKED')
  const edit = useCopyEdit({
    companyId,
    connectionId: props.connection.id,
    entry,
    lake,
    there: copying,
  })
  if (edit.gone) {
    return (
      <section aria-label={t('lake.tables')} className="flex flex-col gap-md">
        <SectionTitle>{t('lake.tables')}</SectionTitle>
        <SeenNotice error={edit.refused} onSee={edit.reopen} />
      </section>
    )
  }
  if (!copying) {
    if (lake.lake.kind === 'NOT_SERVED') return <NotServed reason={lake.lake.reason} />
    return (
      <NoCopy
        companyId={props.companyId}
        connection={props.connection}
        entry={props.entry}
        lake={lake}
        onChoose={props.onChoose}
      />
    )
  }
  return (
    <CopiedTables
      companyId={props.companyId}
      connectionId={props.connection.id}
      entry={props.entry}
      lake={lake}
      edit={edit}
      readAt={props.readAt}
      editable={may.manageCopies}
    />
  )
}

/** Opens the choice once, when the arrival asks and the system's tables are read with none copied. */
function useOpenOnArrival(choose: boolean, lake: Lake | undefined, open: () => void) {
  const may = useMay()
  const opened = useRef(false)
  const ready =
    may.manageCopies &&
    lake?.lake.kind === 'READY' &&
    lake.dictionary?.reading !== true &&
    lake.dictionary?.readAt !== null &&
    lake.tables.length > 0 &&
    lake.tables.every((table) => table.copy.kind === 'UNMARKED')
  useEffect(() => {
    if (!choose || !ready || opened.current) return
    opened.current = true
    open()
  }, [choose, ready, open])
}

/**
 * The Tables tab of a connection that copies into the lake. It reads the tables the kit
 * declares with the lake's marks, and shows what a connection with no copy, a copy and a lake not
 * ready each say. The window of the first copy is held here, beside what the tab shows: the reread
 * after a refused save brings someone else's copy, and the window keeps the choice and the notice.
 */
export function LakeTables(props: TabProps & { read: UseQueryResult<Lake>; choose: boolean }) {
  const { t } = useTranslation('connectors')
  const [choosing, setChoosing] = useState(false)
  const { read } = props
  useOpenOnArrival(props.choose, read.data, () => setChoosing(true))
  const failure = read.isError && (
    <ReadFailure text={sentenceOf(read.error)} onRetry={() => void read.refetch()} />
  )
  if (read.isLoadingError) return failure
  if (read.data === undefined) {
    return (
      <p role="status" className="text-text-2">
        {t('pick.readingDictionary', { name: props.entry.name })}
      </p>
    )
  }
  // A read again that fails is said above what was read before, which holds what the person marked
  // and did not save.
  return (
    <div className="flex flex-col gap-lg">
      {failure}
      <ChooseMore
        companyId={props.companyId}
        connection={props.connection}
        entry={props.entry}
        lake={read.data}
      />
      <TablesOf
        companyId={props.companyId}
        connection={props.connection}
        entry={props.entry}
        lake={read.data}
        readAt={read.dataUpdatedAt}
        onChoose={() => setChoosing(true)}
      />
      {read.data.dictionary !== null && (
        <DictionaryAge
          companyId={props.companyId}
          connectionId={props.connection.id}
          system={props.entry.name}
          dictionary={read.data.dictionary}
        />
      )}
      {choosing && (
        <LinkWindow
          companyId={props.companyId}
          entry={props.entry}
          connections={[]}
          resume={{ connection: props.connection, lake: read.data }}
          onClose={() => setChoosing(false)}
        />
      )}
    </div>
  )
}
