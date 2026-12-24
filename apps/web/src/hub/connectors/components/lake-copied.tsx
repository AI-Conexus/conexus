import type {
  CompanyId,
  ConnectionId,
  ConnectorEntry,
  LakeFullRead,
  LakeInterval,
  LakeTablesOfConnection,
  RunLakeCopy,
} from '@conexus/hub-api'
import { LAKE_FULL_READ_DEFAULT, LAKE_INTERVAL_DEFAULT, setLakeCopy } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { ChevronDownIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChangedNotice } from '../../../components/changed-notice.tsx'
import { SectionTitle } from '../../../components/list.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../components/ui/collapsible.tsx'
import { Notice } from '../../../components/ui/notice.tsx'
import { HubFailure, sentenceOf } from '../../../platform/hub.ts'
import { useEdit } from '../../../platform/use-edit.ts'
import { sendLakeCopy, sendLakeRun, sendLakeStop } from '../api/lake-queries.ts'
import type { Picks, Table } from '../utils/lake-pick.ts'
import {
  chosenOf,
  groupsOf,
  isMarked,
  markedOf,
  prefixOf,
  sourcesOf,
  tablesOf,
} from '../utils/lake-pick.ts'
import { notServedText } from '../utils/lake-run-sentences.ts'
import { dateEffectText } from '../utils/lake-sentences.ts'
import { Controls, RunBar } from './lake-copied-controls.tsx'
import type { TableAsks } from './lake-copied-row.tsx'
import { CopiedRow } from './lake-copied-row.tsx'
import { Group, LakePicker } from './lake-picker.tsx'
import { LeaveDialog, ReadAgainDialog } from './lake-read-again.tsx'

type Lake = LakeTablesOfConnection
type Props = { companyId: CompanyId; connectionId: ConnectionId; entry: ConnectorEntry; lake: Lake }

const NAME_REFUSALS: ReadonlySet<string> = new Set(['COPY_NAME_INVALID', 'COPY_NAME_TAKEN'])

/** What the person has edited so far: the tables, the interval, the date and the whole read, against what is saved. */
function useCopyEdit(props: Props) {
  const { companyId, connectionId, entry, lake } = props
  const params = { companyId, connectionId }
  const edit = useEdit(setLakeCopy, sendLakeCopy, { params }, lake.saved)
  const [parts, setParts] = useState<Picks['parts']>({})
  const [reading, setReading] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const marked = markedOf(edit.value.tables, lake.saved.tables, edit.seen('tables'))
  const picks: Picks = { marked, parts }
  const copied = lake.tables.filter(isMarked)
  const others = lake.tables.filter((one) => one.copy.kind === 'UNMARKED')
  const unmarked = sourcesOf(edit.seen('tables'))
  const leaving = copied.filter((one) => unmarked.has(one.source) && !marked.has(one.source))

  function setPicks(next: Picks) {
    setParts(next.parts)
    edit.set('tables', tablesOf(prefixOf(entry.id), lake.tables, next, edit.value.tables))
  }

  return {
    ...{ picks, setPicks },
    interval: edit.value.interval ?? LAKE_INTERVAL_DEFAULT,
    setInterval: (next: LakeInterval) =>
      edit.set('interval', chosenOf(next, lake.saved.interval, LAKE_INTERVAL_DEFAULT)),
    since: edit.value.startDate ?? '',
    setSince: (next: string) => edit.set('startDate', next === '' ? null : next),
    savedSince: lake.startDate ?? '',
    fullRead: edit.value.fullRead ?? LAKE_FULL_READ_DEFAULT,
    setFullRead: (next: LakeFullRead) =>
      edit.set('fullRead', chosenOf(next, lake.saved.fullRead, LAKE_FULL_READ_DEFAULT)),
    savedFullRead: lake.saved.fullRead ?? LAKE_FULL_READ_DEFAULT,
    ...{ reading, setReading, confirming, setConfirming, leaving, copied, others },
    dirty: edit.dirty,
    save: edit.save,
    saving: edit.write.isPending,
    refused: edit.changed ? edit.write.error : null,
    reopen: edit.reopen,
  }
}

type Edit = ReturnType<typeof useCopyEdit>

/** The writes of the section: "Salvar" sets the copy, "Rodar agora" and "Ler tudo de novo" ask for a round, "Parar cópia" asks the open one to stop. */
function useCopyWrites(props: Props, edit: Edit) {
  const { companyId, connectionId, lake } = props
  const { picks, interval, since, savedSince, fullRead, setReading } = edit
  const hasTypedName = Object.keys(picks.parts).some((source) => picks.marked.has(source))
  const [note, setNote] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [nameRefusal, setNameRefusal] = useState<string | null>(null)
  const run = useMutation(sendLakeRun)
  const stop = useMutation(sendLakeStop)
  const [refusedStop, setRefusedStop] = useState<string | null>(null)
  const params = { companyId, connectionId }
  const round = lake.lastRun?.outcome === 'RUNNING' ? lake.lastRun : null
  const running = round !== null || run.isPending
  // The Hub may keep an ask whose request it refused, so that round offers the stop again.
  const stopping = round?.stopping === true && round.id !== refusedStop

  async function submit() {
    setFailure(null)
    setNameRefusal(null)
    try {
      // `false`: someone else changed it first, and the section says so.
      if (!(await edit.save())) return
    } catch (error) {
      if (error instanceof HubFailure && NAME_REFUSALS.has(error.code) && hasTypedName) {
        setNameRefusal(sentenceOf(error))
      } else {
        setFailure(sentenceOf(error))
      }
      return
    }
    const weekly = fullRead === 'WEEKLY' && interval !== 'MANUAL'
    setNote(dateEffectText(savedSince, since, weekly))
  }

  async function start(body: RunLakeCopy) {
    setFailure(null)
    try {
      await run.mutateAsync({ params, body })
    } catch (error) {
      setFailure(sentenceOf(error))
    }
    setReading(false)
  }

  async function stopRound() {
    setFailure(null)
    setRefusedStop(null)
    try {
      await stop.mutateAsync({ params })
    } catch (error) {
      setRefusedStop(round?.id ?? null)
      setFailure(sentenceOf(error))
    }
  }

  return {
    note,
    failure,
    nameRefusal,
    running,
    stop: { stopping, pending: stop.isPending, send: stopRound },
    saving: edit.saving,
    seeNow: () => {
      setNote(null)
      edit.reopen()
    },
    pending: run.isPending,
    submit,
    start,
    asks: {
      running,
      pending: run.isPending,
      empty: (mayEmpty: Table['source']) => start({ whole: false, mayEmpty }),
      readAgain: (wholeTable: Table['source']) => start({ whole: false, wholeTable }),
    } satisfies TableAsks,
  }
}

/** The copied tables under their subjects. */
function CopiedList(props: {
  tables: Table[]
  all: readonly Table[]
  entry: ConnectorEntry
  picks: Picks
  since: string | null
  running: boolean
  editable: boolean
  weekly: boolean
  asks: TableAsks
  onPicks: (picks: Picks) => void
}) {
  return groupsOf(props.tables, props.entry.subjects).map((group) => (
    <Group key={group.id} label={group.label}>
      {group.tables.map((table) => (
        <CopiedRow
          key={table.source}
          table={table}
          all={props.all}
          picks={props.picks}
          since={props.since}
          running={props.running}
          system={props.entry.name}
          editable={props.editable}
          weekly={props.weekly}
          asks={props.asks}
          onPicks={props.onPicks}
        />
      ))}
    </Group>
  ))
}

/** The title and what the section does; on a source the copy cannot read, why, and what to do with the marks. */
function Heading(props: { editable: boolean; lake: Lake['lake']; database: boolean }) {
  const { t } = useTranslation('connectors')
  return (
    <div className="flex flex-col gap-xs">
      <SectionTitle>{t('lake.tables')}</SectionTitle>
      {props.lake.kind === 'NOT_SERVED' ? (
        <>
          <div className="max-w-message">
            <Notice>{notServedText(props.lake.reason)}</Notice>
          </div>
          <p className="max-w-message text-text-2">{t('notServedMarked')}</p>
        </>
      ) : (
        <p className="max-w-message text-text-2">
          {t(props.database ? 'lake.sectionLeadDatabase' : 'lake.sectionLead')}
        </p>
      )}
      {!props.editable && <p className="max-w-message text-text-2">{t('lake.onlyCopyManager')}</p>}
    </div>
  )
}

/** What the last "Salvar", run or stop said: the effect of the date once saved, or why it did not go. */
function Outcome(props: {
  note: string | null
  failure: string | null
  refused: unknown
  onSee: () => void
}) {
  if (props.refused !== null) return <ChangedNotice error={props.refused} onSee={props.onSee} />
  return (
    <>
      {props.note !== null && (
        <p role="status" className="max-w-message">
          {props.note}
        </p>
      )}
      {props.failure !== null && <Alert tone="danger">{props.failure}</Alert>}
    </>
  )
}

/** The system's other tables, folded away, to mark one more for the lake. */
function OtherTables(props: {
  all: readonly Table[]
  entry: ConnectorEntry
  others: Table[]
  picks: Picks
  refusal: string | null
  uncopyable: readonly string[] | undefined
  onPicks: (picks: Picks) => void
}) {
  const { t } = useTranslation('connectors')
  return (
    <Collapsible>
      <CollapsibleTrigger className="inline-flex h-control items-center gap-xs rounded-control text-label text-text-2 hover:text-text">
        <ChevronDownIcon aria-hidden="true" className="size-4" />
        {t('pick.otherTables', {
          name: props.entry.name,
          count: props.others.length,
        })}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <LakePicker
          entry={props.entry}
          tables={props.others}
          all={props.all}
          picks={props.picks}
          refusal={props.refusal}
          search={false}
          uncopyable={props.uncopyable}
          onPicks={props.onPicks}
        />
      </CollapsibleContent>
    </Collapsible>
  )
}

/** "Ler tudo de novo" and "Salvar" with a table unmarked, each asked before it is sent. */
function Confirmations(props: {
  system: string
  edit: Edit
  writes: ReturnType<typeof useCopyWrites>
}) {
  const { edit, writes } = props
  return (
    <>
      <ReadAgainDialog
        open={edit.reading}
        since={edit.savedSince}
        system={props.system}
        tables={edit.copied}
        pending={writes.pending}
        onConfirm={() => void writes.start({ whole: true })}
        onCancel={() => edit.setReading(false)}
      />
      <LeaveDialog
        open={edit.confirming}
        tables={edit.leaving}
        pending={writes.saving}
        onConfirm={() => void writes.submit().then(() => edit.setConfirming(false))}
        onCancel={() => edit.setConfirming(false)}
      />
    </>
  )
}

/**
 * The copied tables of a connection and everything that changes them: the boxes, the other tables
 * of the system, the interval, "Desde" and "Leitura inteira", "Salvar", "Rodar agora" and
 * "Ler tudo de novo".
 * Who does not manage copies sees the same controls turned off, with the sentence that says who can.
 * On a source the copy cannot read there is only the boxes and "Salvar", to unmark.
 */
export function CopiedTables(props: Props & { editable: boolean; readAt: number }) {
  const { t } = useTranslation('connectors')
  const edit = useCopyEdit(props)
  const writes = useCopyWrites(props, edit)
  const { picks, setPicks, interval, setInterval, since, setSince, savedSince } = edit
  const { copied, others, dirty, setReading, leaving, setConfirming } = edit
  const { note, failure, nameRefusal, running, submit, start } = writes
  const shared = { all: props.lake.tables, entry: props.entry, picks, onPicks: setPicks }
  const served = props.lake.lake.kind !== 'NOT_SERVED'
  return (
    <section aria-label={t('lake.tables')} className="flex flex-col gap-lg">
      <Heading
        editable={props.editable}
        lake={props.lake.lake}
        database={props.entry.database !== null}
      />
      <CopiedList
        tables={copied}
        {...shared}
        since={props.lake.startDate}
        running={running}
        editable={props.editable}
        weekly={props.lake.nextFull !== null}
        asks={writes.asks}
      />
      {props.editable && (others.length > 0 || props.lake.uncopyable !== undefined) && (
        <OtherTables
          {...shared}
          others={others}
          refusal={nameRefusal}
          uncopyable={props.lake.uncopyable}
        />
      )}
      <Controls
        served={served}
        editable={props.editable}
        interval={interval}
        since={since}
        savedSince={savedSince}
        fullRead={edit.fullRead}
        nextFull={edit.fullRead === edit.savedFullRead ? props.lake.nextFull : null}
        dirty={dirty}
        saving={writes.saving}
        onInterval={setInterval}
        onSince={setSince}
        onFullRead={edit.setFullRead}
        onSave={() => (leaving.length > 0 ? setConfirming(true) : void submit())}
      />
      <Outcome
        note={dirty ? null : note}
        failure={failure}
        refused={edit.refused}
        onSee={writes.seeNow}
      />
      {served && (
        <RunBar
          lake={props.lake}
          readAt={props.readAt}
          editable={props.editable}
          running={running}
          stale={since !== savedSince}
          stop={writes.stop}
          onRun={() => void start({ whole: false })}
          onReadAgain={() => setReading(true)}
        />
      )}
      <Confirmations system={props.entry.name} edit={edit} writes={writes} />
    </section>
  )
}
