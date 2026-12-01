import type { CompanyId } from '@conexus/hub-api'
import { useMutation, useQuery } from '@tanstack/react-query'
import { BellIcon } from 'lucide-react'
import { useState } from 'react'
import { sentenceOf } from '../../platform/hub.ts'
import { Alert } from '../../ui/alert.tsx'
import { Button } from '../../ui/button.tsx'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.tsx'
import { Skeleton } from '../../ui/skeleton.tsx'
import { Empty, ReadFailure } from '../../ui/states.tsx'
import { notificationsQuery, sendNotificationsRead } from './queries.ts'

const EVERY_MINUTE = 60_000
/** The notifications, read again every minute while the window is visible (web W10). */
function polled(companyId: CompanyId) {
  return {
    ...notificationsQuery(companyId),
    refetchInterval: EVERY_MINUTE,
    refetchIntervalInBackground: false,
  }
}

const NO_NOTIFICATIONS = 'Nenhuma notificação.'

function unreadText(count: number): string {
  return count === 1 ? '1 não lida' : `${count} não lidas`
}

/** The count of notifications not yet read, the one reading the bell and the phone's menu button share. */
export function useUnread(companyId: CompanyId): number {
  return useQuery(polled(companyId)).data?.unread ?? 0
}

/** What the phone's menu button adds to its name while something is unread; nothing when all is read. */
export function unreadNote(count: number): string | undefined {
  if (count === 0) return undefined
  return count === 1 ? '1 notificação não lida' : `${count} notificações não lidas`
}

/**
 * No notice has a screen any more, neither the old automations' nor the publish request's. The panel
 * keeps the count and the marking, so an old unread notice can still be cleared.
 */
function Panel({ companyId }: { companyId: CompanyId }) {
  const read = useQuery(polled(companyId))
  const mark = useMutation(sendNotificationsRead)
  if (read.isPending) return <Skeleton className="h-16 w-full" />
  if (read.isError)
    return <ReadFailure text={sentenceOf(read.error)} onRetry={() => void read.refetch()} />
  const { unread } = read.data
  return (
    <>
      {unread > 0 && (
        <Button
          size="sm"
          disabled={mark.isPending}
          onClick={() => mark.mutate({ params: { companyId }, body: { all: true } })}
        >
          Marcar todas como lidas
        </Button>
      )}
      {mark.isError && <Alert tone="danger">{sentenceOf(mark.error)}</Alert>}
      <Empty>{NO_NOTIFICATIONS}</Empty>
    </>
  )
}

/**
 * The bell of the frame (step 24.2, U3; web W10): the number of notifications not yet read, read
 * again every minute while the window is visible and when the panel opens.
 */
export function NotificationBell({ companyId }: { companyId: CompanyId }) {
  const [open, setOpen] = useState(false)
  const unread = useUnread(companyId)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative size-10"
            aria-label={unread === 0 ? 'Notificações' : `Notificações: ${unreadText(unread)}`}
          />
        }
      >
        <BellIcon aria-hidden="true" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-xs -right-xs grid h-4 min-w-4 place-items-center rounded-pill bg-danger px-xs text-label text-on-ink"
          >
            {unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" side="right" className="w-80 max-w-[calc(100vw-2rem)]">
        <h2 className="font-display text-title">Notificações</h2>
        <Panel companyId={companyId} />
      </PopoverContent>
    </Popover>
  )
}
