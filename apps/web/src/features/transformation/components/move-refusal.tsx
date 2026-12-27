import type { TableReader } from '@conexus/contracts'
import { TABLE_MOVE_REFUSALS } from '@conexus/contracts'
import type { QueryKey, UseQueryResult } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CircleAlertIcon, CornerDownRightIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ChangedNotice } from '../../../components/changed-notice.tsx'
import { Button, buttonVariants } from '../../../components/ui/button.tsx'
import { DialogBody, DialogFooter } from '../../../components/ui/dialog.tsx'
import { HubFailure, sentenceOf } from '../../../platform/hub.ts'
import { sqlNameOf } from '../../../platform/lake-folders.ts'

/** Whether the Hub answered that it will not move; a call with no answer is not a refusal. */
export function isRefusal(error: unknown): error is HubFailure {
  return error instanceof HubFailure && !error.outcomeUnknown
}

/** A move's refusals, and the table or folder that left meanwhile. */
const REFUSED_BEFORE: ReadonlySet<string> = new Set([...TABLE_MOVE_REFUSALS, 'NOT_FOUND'])

/** The refusal the move would get, as the read before it answered; another failure is retried. */
export function refusedBefore(read: UseQueryResult<unknown>): HubFailure | null {
  if (read.isFetching || !isRefusal(read.error)) return null
  return REFUSED_BEFORE.has(read.error.code) ? read.error : null
}

/**
 * The refusals of one folder alone, which another choice answers: they stay beside the folders, so
 * walking the list with the arrows never takes the list away (card #2338).
 */
export const OF_THE_FOLDER: ReadonlySet<string> = new Set([
  'LAKE_TABLE_NAME_TOO_LONG',
  'LAKE_TABLE_NAME_TAKEN',
])

/** The window that turns into a refusal keeps the keyboard inside it, on what closes it. */
function focusOnShow(button: HTMLElement | null) {
  button?.focus()
}

/** Why the Hub will not move, and the treatment to open when one is the reason. */
export function Reason(props: { error: HubFailure; readers: readonly TableReader[] }) {
  const { t } = useTranslation('treatment')
  const named = props.error.table
  const reader = props.readers.find((one) => sqlNameOf('gold', one.name) === named)
  return (
    <div role="alert" className="flex gap-md rounded-control bg-surface-3 p-md">
      <CircleAlertIcon aria-hidden="true" className="mt-xs size-4 shrink-0 text-danger-text" />
      <div className="flex min-w-0 flex-col gap-sm">
        <p className="font-medium">{t('move.refused')}</p>
        <p>{sentenceOf(props.error)}</p>
        {named !== undefined && (
          <p className="flex flex-wrap items-center gap-sm">
            <CornerDownRightIcon aria-hidden="true" className="size-4 shrink-0 text-text-2" />
            <span className="break-all font-mono text-fact">{named}</span>
            {reader !== undefined && (
              <Link
                from="/$company"
                to="/$company/data/$layer/$table"
                params={{ layer: 'gold', table: reader.name }}
                aria-label={t('move.openNamed', { table: named })}
                className={`${buttonVariants({ variant: 'ghost', size: 'sm' })} w-fit`}
              >
                {t('move.open')}
              </Link>
            )}
          </p>
        )}
      </div>
    </div>
  )
}

/** The window of a move the Hub refused whatever the folder: the reason, and only to close. */
export function Refusal(props: {
  error: HubFailure
  readers: readonly TableReader[]
  onDone: () => void
  onSee: () => void
  /** The reads of the table under its old name, which answer "not there" once it moved. */
  left: readonly QueryKey[]
}) {
  const { t } = useTranslation('treatment')
  // Someone else moved it first: not a rule to explain, only what stands to look at.
  if (props.error.code === 'WRITE_STALE')
    return (
      <DialogBody>
        <ChangedNotice error={props.error} onSee={props.onSee} left={props.left} />
      </DialogBody>
    )
  return (
    <>
      <DialogBody>
        <Reason error={props.error} readers={props.readers} />
      </DialogBody>
      <DialogFooter>
        <div className="flex justify-end">
          <Button ref={focusOnShow} variant="primary" onClick={props.onDone}>
            {t('move.understood')}
          </Button>
        </div>
      </DialogFooter>
    </>
  )
}
