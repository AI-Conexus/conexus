import type { QueryFilters } from '@tanstack/react-query'
import { notifyManager, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { HubFailure, sentenceOf } from '../platform/hub.ts'
import { Alert } from './ui/alert.tsx'
import { Button } from './ui/button.tsx'

/** The reads on screen whose last read again failed: they still show what was read before. */
const BEHIND = {
  type: 'active',
  predicate: (query) => query.state.status === 'error' && query.state.data !== undefined,
} satisfies QueryFilters

/**
 * `onSee`, once what is on screen is what stands: a read that is behind is read again first, and
 * one that fails again keeps the screen as it is and says so.
 */
function useSeeNow(onSee: () => void) {
  const client = useQueryClient()
  const latest = useRef(onSee)
  useLayoutEffect(() => {
    latest.current = onSee
  })
  const read = useMutation({
    mutationFn: async () => {
      await client.refetchQueries(BEHIND)
      const [still] = client.getQueryCache().findAll(BEHIND)
      if (still !== undefined) throw still.state.error
    },
    meta: { keepCache: true },
    // After the screen was told of what was just read, so `onSee` compares with that.
    onSuccess: () => notifyManager.schedule(() => latest.current()),
  })
  function see() {
    if (client.getQueryCache().findAll(BEHIND).length === 0) onSee()
    else read.mutate()
  }
  return { see, reading: read.isPending, failure: read.error }
}

/**
 * A refused write's words; for one refused because someone else changed it first, also the way to
 * what stands.
 */
export function ChangedNotice(props: { error: unknown; onSee: () => void }) {
  const { t } = useTranslation()
  const changed = props.error instanceof HubFailure && props.error.code === 'WRITE_STALE'
  const now = useSeeNow(props.onSee)
  return (
    <div className="flex flex-col items-start gap-sm">
      <Alert tone="danger">{sentenceOf(props.error)}</Alert>
      {changed && (
        <Button size="sm" disabled={now.reading} onClick={now.see}>
          {t('seeNow')}
        </Button>
      )}
      {now.failure !== null && <Alert tone="danger">{sentenceOf(now.failure)}</Alert>}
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
