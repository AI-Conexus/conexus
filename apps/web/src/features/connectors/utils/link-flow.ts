import type {
  CompanyId,
  Connection,
  ConnectionId,
  ConnectorEntry,
  LakeInterval,
  LakeTablesOfConnection,
  LocalizedText,
} from '@conexus/contracts'
import { LAKE_INTERVAL_DEFAULT, setLakeCopy } from '@conexus/contracts'
import type { QueryClient } from '@tanstack/react-query'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { setServerError, setWriteError, useSchemaForm } from '../../../components/form.tsx'
import { useAttemptKey } from '../../../platform/attempt-key.ts'
import { HubFailure, sentenceOf, unconfirmedText } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { useEdit } from '../../../platform/use-edit.ts'
import { lakeTablesQuery, sendLakeCopy } from '../api/lake-queries.ts'
import { sendLink, sendReconnect, sendTest } from '../api/queries.ts'
import { NAME, schemaOf, suggestedName } from '../components/link-fields.tsx'
import type { Refusal } from '../components/said.tsx'
import type { Picks } from './lake-pick.ts'
import { chosenOf, markedOf, NOTHING_SAVED, prefixOf, tablesOf } from './lake-pick.ts'
import { saveFailureText } from './lake-sentences.ts'
import { useMay } from './may.ts'

type Lake = LakeTablesOfConnection

/** Where the window is, as one state: what each step holds exists only in that step (code C21). */
export type Stage =
  | { step: 'ACCESS' }
  | { step: 'TESTING'; phase: 'TEST' | 'READ' }
  | { step: 'REFUSED'; answer: Refusal }
  | { step: 'CHOOSE'; lake: Lake }
  | { step: 'WHEN'; lake: Lake }
  | { step: 'LINKED'; outcome: 'STARTED'; tables: number }
  | { step: 'LINKED'; outcome: 'NO_COPY' | 'NOT_ALLOWED' }
  | { step: 'LINKED'; outcome: 'NOT_SERVED'; reason: LocalizedText }

/** How long the window waits between two looks at a reading of the dictionary. */
const WHILE_READING = 2_000

const NAME_REFUSALS: ReadonlySet<string> = new Set(['COPY_NAME_INVALID', 'COPY_NAME_TAKEN'])

export function barOf(stage: Stage): number | null {
  switch (stage.step) {
    case 'ACCESS':
    case 'REFUSED':
      return 0
    case 'TESTING':
      return 1
    case 'CHOOSE':
      return 2
    case 'WHEN':
      return 3
    case 'LINKED':
      return null
  }
}

/** The step that follows a working test: the tables to choose from, or "Ligado" when there is nothing to choose or no right to. A source the copy cannot read is said to everyone. */
function afterRead(lake: Lake, mayManageCopies: boolean): Stage {
  if (lake.lake.kind === 'NOT_SERVED') {
    return { step: 'LINKED', outcome: 'NOT_SERVED', reason: lake.lake.reason }
  }
  if (!mayManageCopies) return { step: 'LINKED', outcome: 'NOT_ALLOWED' }
  if (lake.lake.kind === 'UNAVAILABLE' || lake.tables.length === 0) {
    return { step: 'LINKED', outcome: 'NO_COPY' }
  }
  return { step: 'CHOOSE', lake }
}

type Props = {
  companyId: CompanyId
  entry: ConnectorEntry
  connections: readonly Connection[]
  resume?: { connection: Connection; lake: Lake }
  onClose: () => void
}

/** What the person picks in the window, kept as the edit of the copy it becomes. */
function useChoice(props: Props, stage: Stage, connection: Connection | undefined) {
  const { companyId, entry } = props
  const lake = 'lake' in stage ? stage.lake : undefined
  const saved = lake?.saved ?? NOTHING_SAVED
  const edit = useEdit(
    setLakeCopy,
    sendLakeCopy,
    connection && { params: { companyId, connectionId: connection.id } },
    saved,
  )
  const [parts, setParts] = useState<Picks['parts']>({})
  const marked = markedOf(edit.value.tables, saved.tables, edit.seen('tables'))

  return {
    edit,
    picks: { marked, parts } satisfies Picks,
    setPicks: (next: Picks) => {
      setParts(next.parts)
      const tables = lake?.tables ?? []
      edit.set('tables', tablesOf(prefixOf(entry.id), tables, next, edit.value.tables))
    },
    /** A lake read again starts with nothing picked; the date asked at the access stays. */
    unpick: () => {
      setParts({})
      edit.set('tables', [])
    },
    since: edit.value.startDate ?? '',
    setSince: (next: string) => edit.set('startDate', next === '' ? null : next),
    interval: edit.value.interval ?? LAKE_INTERVAL_DEFAULT,
    setInterval: (next: LakeInterval) =>
      edit.set('interval', chosenOf(next, saved.interval, LAKE_INTERVAL_DEFAULT)),
  }
}

/** What the window holds while it moves: the step and what each step reads. */
function useWindowState(props: Props) {
  const { resume } = props
  const [stage, setStage] = useState<Stage>(
    resume ? { step: 'CHOOSE', lake: resume.lake } : { step: 'ACCESS' },
  )
  const [connection, setConnection] = useState<Connection | undefined>(resume?.connection)
  const choice = useChoice(props, stage, connection)
  const [error, setError] = useState<string | null>(null)
  const [nameRefusal, setNameRefusal] = useState<string | null>(null)
  return {
    ...{ stage, setStage, connection, setConnection, ...choice },
    ...{ error, setError, nameRefusal, setNameRefusal },
  }
}

type State = ReturnType<typeof useWindowState>

/** The connection's tables; the test started a reading of its dictionary, which the choice waits. */
async function listedOnceRead(client: QueryClient, companyId: CompanyId, id: ConnectionId) {
  for (;;) {
    const lake = await client.fetchQuery({ ...lakeTablesQuery(companyId, id), staleTime: 0 })
    if (lake.dictionary?.reading !== true) return lake
    await new Promise((resolve) => setTimeout(resolve, WHILE_READING))
  }
}

/** The access: the keys sealed by the Hub, the test, and the read of what the system offers. */
function useAccess(props: Props, state: State) {
  const { companyId, entry } = props
  const { connection, setConnection, setStage, unpick } = state
  const may = useMay()
  const queryClient = useQueryClient()
  const attempt = useAttemptKey()
  const link = useMutation(sendLink)
  const reconnect = useMutation(sendReconnect)
  const run = useMutation(sendTest)
  const form = useSchemaForm(schemaOf(entry), {
    [NAME]: suggestedName(entry, props.connections),
    ...Object.fromEntries(entry.fields.map((field) => [field.name, ''])),
  })

  async function keys(values: Record<string, string>): Promise<Connection> {
    const { [NAME]: name = '', ...credential } = values
    if (connection) {
      const sent = await reconnect.mutateAsync({
        params: { companyId, connectionId: connection.id },
        body: { credential },
      })
      return sent.connection
    }
    const sent = await attempt((attemptKey) =>
      link.mutateAsync({
        params: { companyId },
        body: { connector: entry.id, name, credential },
        attemptKey,
      }),
    )
    return sent.connection
  }

  async function read(target: Connection) {
    setStage({ step: 'TESTING', phase: 'READ' })
    const lake = await listedOnceRead(queryClient, companyId, target.id)
    unpick()
    setStage(afterRead(lake, may.manageCopies))
  }

  async function test(target: Connection) {
    setConnection(target)
    setStage({ step: 'TESTING', phase: 'TEST' })
    try {
      const answer = await run.mutateAsync({ params: { companyId, connectionId: target.id } })
      if (answer.result !== 'WORKING') {
        setStage({ step: 'REFUSED', answer })
        return
      }
      await read(target)
    } catch (failure) {
      setStage({ step: 'ACCESS' })
      setServerError(form, failure)
    }
  }

  async function submit(values: Record<string, string>) {
    let target: Connection
    try {
      target = await keys(values)
    } catch (failure) {
      setWriteError(
        form,
        failure,
        unconfirmedText(
          i18n.t('connectors:unconfirmed.link'),
          i18n.t('connectors:unconfirmed.retry'),
        ),
        {
          CONNECTION_NAME_INVALID: NAME,
          CONNECTION_NAME_TAKEN: NAME,
        },
      )
      return
    }
    await test(target)
  }

  /** The other person sent the keys of a link: the window goes on from the test. */
  async function arrive(target: Connection) {
    await test(target)
  }

  return { form, submit, arrive }
}

/** "Ligar e copiar agora": the one `PUT` that sets the copy; a refused name sends the person back to choose. */
function useFinish(props: Props, state: State) {
  const { connection, picks, edit, setStage, setError, setNameRefusal } = state

  async function finish(lake: Lake) {
    if (!connection) throw new RangeError('The window links a connection before it copies')
    setError(null)
    setNameRefusal(null)
    const tables = lake.tables.filter((one) => picks.marked.has(one.source)).length
    try {
      // `false`: someone else set this copy first, and the step says so.
      if (!(await edit.save())) return
    } catch (failure) {
      if (failure instanceof HubFailure && NAME_REFUSALS.has(failure.code)) {
        setNameRefusal(sentenceOf(failure))
        setStage({ step: 'CHOOSE', lake })
        return
      }
      setError(saveFailureText(failure))
      return
    }
    // Opened from the source's own page, the copy shows there: the window is done.
    if (props.resume) props.onClose()
    else setStage({ step: 'LINKED', outcome: 'STARTED', tables })
  }

  return { finish, saving: edit.write.isPending, refused: edit.changed ? edit.write.error : null }
}

/** The window's state and what moves it: the keys, the test, the read, and the one `PUT` that sets the copy. */
export function useLinkFlow(props: Props) {
  const state = useWindowState(props)
  const access = useAccess(props, state)
  const copy = useFinish(props, state)
  return { ...state, ...access, ...copy }
}
