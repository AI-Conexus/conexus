import type {
  CompanyId,
  ConnectionId,
  ConnectorEntry,
  LakeFullRead,
  LakeInterval,
  LakeTablesOfConnection,
} from '@conexus/contracts'
import { LAKE_FULL_READ_DEFAULT, LAKE_INTERVAL_DEFAULT, setLakeCopy } from '@conexus/contracts'
import { useState } from 'react'
import { useEdit } from '../../../platform/use-edit.ts'
import { sendLakeCopy } from '../api/lake-queries.ts'
import type { Picks } from '../utils/lake-pick.ts'
import { chosenOf, isMarked, markedOf, prefixOf, sourcesOf, tablesOf } from '../utils/lake-pick.ts'

type Props = {
  companyId: CompanyId
  connectionId: ConnectionId
  entry: ConnectorEntry
  lake: LakeTablesOfConnection
}

/**
 * What the person has edited so far: the tables, the interval, the date and the whole read, against
 * what is saved. `there` is `false` once the connection copies no table: a draft then says so.
 */
export function useCopyEdit(props: Props & { there: boolean }) {
  const { companyId, connectionId, entry, lake, there } = props
  const params = { companyId, connectionId }
  const edit = useEdit(setLakeCopy, sendLakeCopy, { params }, lake.saved, there)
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
    gone: edit.gone,
    refused: edit.changed ? edit.refused : null,
    reopen: (): void => {
      if (edit.gone) setParts({})
      edit.reopen()
    },
  }
}
