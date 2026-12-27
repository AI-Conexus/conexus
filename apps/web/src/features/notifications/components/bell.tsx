import type { CompanyId, CompanyNickname, NotificationRow } from '@conexus/contracts'
import { noticedConnectionPath, noticedTablePath } from '@conexus/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useParams } from '@tanstack/react-router'
import { BellIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { List, Row, rowBody } from '../../../components/list.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Popover, PopoverContent, PopoverTrigger } from '../../../components/ui/popover.tsx'
import { RailButton, TileFace } from '../../../components/ui/rail-tile.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { cn } from '../../../platform/cn.ts'
import { dayAndHour } from '../../../platform/dates.ts'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'
import { notificationsQuery, sendNotificationsRead } from '../api/queries.ts'

const EVERY_MINUTE = 60_000
/** The notifications, read again every minute while the window is visible (web W10). */
function polled(companyId: CompanyId) {
  return {
    ...notificationsQuery(companyId),
    refetchInterval: EVERY_MINUTE,
    refetchIntervalInBackground: false,
  }
}

const NO_NOTIFICATIONS = i18n.t('notifications:none')

function unreadText(count: number): string {
  return i18n.t('notifications:unread', { count })
}

/** The count of notifications not yet read, the one reading the bell and the phone's menu button share. */
export function useUnread(companyId: CompanyId): number {
  return useQuery(polled(companyId)).data?.unread ?? 0
}

/** What the phone's menu button adds to its name while something is unread; nothing when all is read. */
export function unreadNote(count: number): string | undefined {
  if (count === 0) return undefined
  return i18n.t('notifications:unreadNote', { count })
}

/**
 * What a notice says: the table by its label in Prata and its name in Ouro, or that it left; or the
 * connection that stopped.
 */
function noticeText(notice: NotificationRow): string {
  if (notice.kind === 'CONNECTION_REFUSED')
    return i18n.t('notifications:connectionRefused', { name: notice.connection.name })
  const { kind, table } = notice
  if (table === null) return i18n.t('notifications:tableGone')
  const name = table.layer === 'silver' ? textOf(table.label) : table.name
  return kind === 'TREATMENT_HELD'
    ? i18n.t('notifications:held', { name })
    : i18n.t('notifications:back', { name })
}

/** Where tapping a notice leads: its table or its connection; a table that left, the company's page. */
function noticePath(company: CompanyNickname, notice: NotificationRow): string {
  if (notice.kind === 'CONNECTION_REFUSED') return noticedConnectionPath(company, notice.connection)
  return notice.table === null ? `/${company}` : noticedTablePath(company, notice.table)
}

function Item(props: { notice: NotificationRow; onTap: () => void }) {
  const { t } = useTranslation('notifications')
  const { notice } = props
  const { company } = useParams({ from: '/_app/$company' })
  return (
    <Row>
      <Link
        to={noticePath(company, notice)}
        onClick={props.onTap}
        className={cn(rowBody({ kind: 'link' }), 'justify-start')}
      >
        <span
          aria-hidden="true"
          className={cn('size-2 shrink-0 rounded-pill', !notice.read && 'bg-ink')}
        />
        <span className="flex min-w-0 flex-col gap-xs">
          <span
            className={cn('break-words', notice.read ? 'text-text-2' : 'font-medium text-text')}
          >
            {!notice.read && <span className="sr-only">{t('unreadPrefix')}</span>}
            {noticeText(notice)}
          </span>
          <span className="text-label text-text-2">{dayAndHour(notice.createdAt)}</span>
        </span>
      </Link>
    </Row>
  )
}

/** The first page's notices, newest first; tapping one opens its table and marks it read. */
function Panel(props: { companyId: CompanyId; onTap: () => void }) {
  const { t } = useTranslation('notifications')
  const { companyId } = props
  const read = useQuery(polled(companyId))
  const mark = useMutation(sendNotificationsRead)
  if (read.isPending) return <Skeleton className="h-16 w-full" />
  if (read.isError)
    return <ReadFailure text={sentenceOf(read.error)} onRetry={() => void read.refetch()} />
  const { unread } = read.data
  const notices = read.data.notifications
  return (
    <>
      {unread > 0 && (
        <Button
          size="sm"
          disabled={mark.isPending}
          onClick={() => mark.mutate({ params: { companyId }, body: { all: true } })}
        >
          {t('markAll')}
        </Button>
      )}
      {mark.isError && <Alert tone="danger">{sentenceOf(mark.error)}</Alert>}
      {notices.length === 0 ? (
        <Empty>{NO_NOTIFICATIONS}</Empty>
      ) : (
        <div className="max-h-96 overflow-y-auto">
          <List>
            {notices.map((notice) => (
              <Item
                key={notice.id}
                notice={notice}
                onTap={() => {
                  if (!notice.read)
                    mark.mutate({ params: { companyId }, body: { ids: [notice.id] } })
                  props.onTap()
                }}
              />
            ))}
          </List>
        </div>
      )}
    </>
  )
}

/**
 * The bell of the frame (step 24.2, U3; web W10): the number of notifications not yet read, read
 * again every minute while the window is visible and when the panel opens. Tapping a notice opens
 * its table and marks it read.
 */
export function NotificationBell({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('notifications')
  const [open, setOpen] = useState(false)
  const unread = useUnread(companyId)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<RailButton />}
        aria-label={
          unread === 0
            ? t('nav.notices', { ns: 'common' })
            : t('noticesWithCount', { unread: unreadText(unread) })
        }
      >
        <TileFace
          icon={BellIcon}
          label={t('nav.notices', { ns: 'common' })}
          badge={
            unread > 0 && (
              <span
                aria-hidden="true"
                className="absolute -top-xs -right-xs grid h-4 min-w-4 place-items-center rounded-pill bg-danger px-xs text-label text-on-ink"
              >
                {unread}
              </span>
            )
          }
        />
      </PopoverTrigger>
      <PopoverContent align="end" side="right" className="w-80 max-w-[calc(100vw-2rem)]">
        <h2 className="font-display text-title">{t('title')}</h2>
        <Panel companyId={companyId} onTap={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}
