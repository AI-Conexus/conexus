import type { QueryFilters, QueryKey } from '@tanstack/react-query'
import { notifyManager, partialMatchKey, useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HubFailure, isNotFound, sentenceOf } from '../platform/hub.ts'
import { Alert } from './ui/alert.tsx'
import { Button } from './ui/button.tsx'
import { TableCell, TableRow } from './ui/table.tsx'

/** The whole notice, so the button the person just pressed stays in view under the new sentence. */
function bringNoticeIntoView(node: HTMLElement | null) {
  node?.parentElement?.scrollIntoView({ block: 'nearest' })
}

/** Where the person last pressed, anywhere on the page. */
let pressedX: number | undefined
window.addEventListener(
  'pointerdown',
  (event) => {
    pressedX = event.clientX
  },
  { capture: true },
)

/**
 * Whether the button takes the far side. The notice comes into view over what was just pressed, and
 * a second press there must not throw the choice away: the button is born in the other half.
 */
function useAwayFromPress() {
  const [atEnd, setAtEnd] = useState(false)
  const measure = useCallback((node: HTMLElement | null) => {
    if (node === null || pressedX === undefined) return
    const { left, width } = node.getBoundingClientRect()
    setAtEnd(pressedX < left + width / 2)
  }, [])
  return { measure, atEnd }
}

/**
 * The reads on screen whose last read again failed: they still show what was read before. A read
 * under one of `left`, the keys of a target that moved or was removed, answered "not there" is not
 * behind: that is what stands (card #2472). Any other "not there" still holds the screen.
 */
function behind(left: readonly QueryKey[]) {
  return {
    type: 'active',
    predicate: (query) =>
      query.state.status === 'error' &&
      query.state.data !== undefined &&
      !(isNotFound(query.state.error) && left.some((key) => partialMatchKey(query.queryKey, key))),
  } satisfies QueryFilters
}

/**
 * `onSee`, once what is on screen is what stands: a read that is behind is read again first, and
 * one that fails again keeps the screen as it is and says so.
 */
function useSeeNow(onSee: () => void, left: readonly QueryKey[]) {
  const client = useQueryClient()
  const latest = useRef(onSee)
  useLayoutEffect(() => {
    latest.current = onSee
  })
  const read = useMutation({
    mutationFn: async () => {
      await client.refetchQueries(behind(left))
      const [still] = client.getQueryCache().findAll(behind(left))
      if (still !== undefined) throw still.state.error
    },
    meta: { keepCache: true },
    // After the screen was told of what was just read, so `onSee` compares with that.
    onSuccess: () => notifyManager.schedule(() => latest.current()),
  })
  function see() {
    if (client.getQueryCache().findAll(behind(left)).length === 0) onSee()
    else read.mutate()
  }
  return { see, reading: read.isPending, failure: read.error }
}

/**
 * A refused write's words; for one refused because someone else changed it first, also the way to
 * what stands.
 */
export function ChangedNotice(props: {
  error: unknown
  onSee: () => void
  left?: readonly QueryKey[]
}) {
  const { t } = useTranslation()
  const changed = props.error instanceof HubFailure && props.error.code === 'WRITE_STALE'
  const now = useSeeNow(props.onSee, props.left ?? [])
  const away = useAwayFromPress()
  return (
    <div ref={away.measure} className="flex w-full flex-col items-start gap-sm">
      <Alert tone="danger">{sentenceOf(props.error)}</Alert>
      {now.failure !== null && (
        <div ref={bringNoticeIntoView}>
          <Alert tone="danger">{sentenceOf(now.failure)}</Alert>
        </div>
      )}
      {changed && (
        <Button
          size="sm"
          className={away.atEnd ? 'self-end' : undefined}
          disabled={now.reading}
          onClick={now.see}
        >
          {t('seeNow')}
        </Button>
      )}
    </div>
  )
}

function bringIntoView(node: HTMLElement | null) {
  node?.scrollIntoView({ block: 'nearest' })
}

/** Comes into view as it appears: the row or button that sent the write may sit at the edge. */
export function SeenNotice(props: { error: unknown; onSee: () => void }) {
  return (
    <div ref={bringIntoView}>
      <ChangedNotice {...props} />
    </div>
  )
}

/** The refused write of one row of a table, in its own row under it; no error, no row. */
export function RefusalRow(props: { error: unknown; onSee: () => void; columns: number }) {
  if (props.error === null) return null
  return (
    <TableRow>
      <TableCell colSpan={props.columns} className="whitespace-normal px-sm py-sm">
        <SeenNotice error={props.error} onSee={props.onSee} />
      </TableCell>
    </TableRow>
  )
}
