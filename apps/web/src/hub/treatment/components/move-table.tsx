import type {
  CompanyId,
  LakeFolder,
  LakeLayer,
  LakeTableName,
  MovedTableId,
  ReachTarget,
  TableReader,
} from '@conexus/hub-api'
import { TABLE_MOVE_REFUSALS } from '@conexus/hub-api'
import type { UseQueryResult } from '@tanstack/react-query'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { TFunction } from 'i18next'
import {
  ArrowRightIcon,
  CircleAlertIcon,
  CornerDownRightIcon,
  FolderInputIcon,
  InfoIcon,
  MoreHorizontalIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { ChangedNotice } from '../../../components/changed-notice.tsx'
import { FolderPicker, folderChoices } from '../../../components/folder-picker.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Dialog, DialogBody, DialogContent, DialogFooter } from '../../../components/ui/dialog.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu.tsx'
import { useNotice } from '../../../components/ui/notice.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { HubFailure, sentenceOf, unconfirmedText, writeFailureText } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { folderOf, levelName, nameIn, sqlNameOf } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import {
  sendTableMove,
  tableFoldersQuery,
  tableMoveReachQuery,
  tableReadersQuery,
} from '../api/queries.ts'
import { useMay } from '../utils/may.ts'

type Props = {
  companyId: CompanyId
  layer: Exclude<LakeLayer, 'bronze'>
  table: LakeTableName
  /** The table the person saw under that name: the Hub moves that one, or none. */
  tableId: MovedTableId
  onMoved?: ((name: LakeTableName) => void) | undefined
  /** The folder "Para onde" opens on; absent, the table's own. */
  into?: LakeFolder | undefined
}

/** Who stops and who starts reading the table with the move, by name, as the Hub works it out. */
function reachText(
  t: TFunction<'treatment'>,
  reach: Readonly<{ loses: readonly ReachTarget[]; gains: readonly ReachTarget[] }>,
): string {
  function named(targets: readonly ReachTarget[]) {
    return targets
      .map((target) => (target.kind === 'COMPANY' ? i18n.t('access:wholeCompany') : target.name))
      .join(', ')
  }
  return [
    reach.loses.length > 0 && t('move.loses', { names: named(reach.loses) }),
    reach.gains.length > 0 && t('move.gains', { names: named(reach.gains) }),
    t('move.marksGo'),
  ]
    .filter(Boolean)
    .join(' ')
}

function ReaderLink({ reader }: { reader: TableReader }) {
  return (
    <Link
      from="/$company"
      to="/$company/data/$layer/$table"
      params={{ layer: 'gold', table: reader.name }}
      className="break-all font-mono text-fact underline underline-offset-2"
    >
      {sqlNameOf('gold', reader.name)}
    </Link>
  )
}

function Readers({ readers }: { readers: readonly TableReader[] }) {
  const { t } = useTranslation('treatment')
  if (readers.length === 0) return null
  return (
    <div className="flex flex-col gap-sm">
      <p>{t('move.readers', { count: readers.length })}</p>
      <ul className="flex flex-col gap-xs">
        {readers.map((reader) => (
          <li key={reader.id}>
            <ReaderLink reader={reader} />
          </li>
        ))}
      </ul>
      <p>{t('move.rewrites')}</p>
    </div>
  )
}

/** Whether the Hub answered that it will not move; a call with no answer is not a refusal. */
function isRefusal(error: unknown): error is HubFailure {
  return error instanceof HubFailure && !error.outcomeUnknown
}

/** A move's refusals, and the table or folder that left meanwhile. */
const REFUSED_BEFORE: ReadonlySet<string> = new Set([...TABLE_MOVE_REFUSALS, 'NOT_FOUND'])

/** The refusal the move would get, as the read before it answered; another failure is retried. */
function refusedBefore(read: UseQueryResult<unknown>): HubFailure | null {
  if (read.isFetching || !isRefusal(read.error)) return null
  return REFUSED_BEFORE.has(read.error.code) ? read.error : null
}

/** The window that turns into a refusal keeps the keyboard inside it, on what closes it. */
function focusOnShow(button: HTMLElement | null) {
  button?.focus()
}

/** The move the Hub refused: why, and the treatment to open when one is the reason. */
function Refusal(props: {
  error: HubFailure
  readers: readonly TableReader[]
  onDone: () => void
}) {
  const { t } = useTranslation('treatment')
  if (props.error.code === 'WRITE_STALE')
    return (
      <DialogBody>
        <ChangedNotice error={props.error} onSee={props.onDone} />
      </DialogBody>
    )
  const named = props.error.table
  const reader = props.readers.find((one) => sqlNameOf('gold', one.name) === named)
  return (
    <>
      <DialogBody>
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
                    className="text-text-2 underline underline-offset-2"
                  >
                    {t('move.open')}
                  </Link>
                )}
              </p>
            )}
          </div>
        </div>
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

/** What the move does: the name the table takes, and who stops and who starts reading it. */
function Outcome(props: {
  from: string
  to: string
  reach: UseQueryResult<Parameters<typeof reachText>[1]>
}) {
  const { t } = useTranslation('treatment')
  const { reach } = props
  return (
    <div className="flex flex-col gap-sm">
      <p className="flex gap-sm">
        <ArrowRightIcon aria-hidden="true" className="mt-xs size-4 shrink-0 text-text-2" />
        <span className="min-w-0">
          <Trans
            t={t}
            i18nKey="move.rename"
            values={{ from: props.from, to: props.to }}
            components={{ fact: <code className="wrap-anywhere font-mono text-fact" /> }}
          />
        </span>
      </p>
      {reach.isLoading && <Skeleton className="h-6 w-full" />}
      {reach.isSuccess && (
        <p className="flex gap-sm text-text-2">
          <InfoIcon aria-hidden="true" className="mt-xs size-4 shrink-0" />
          <span className="wrap-break-word min-w-0">{reachText(t, reach.data)}</span>
        </p>
      )}
    </div>
  )
}

function MoveForm(props: Props & { onDone: () => void }) {
  const { companyId, layer, table, tableId } = props
  const { t } = useTranslation('treatment')
  const notice = useNotice()
  const from = folderOf(table)
  const [to, setTo] = useState(props.into ?? from)
  const folders = useQuery(tableFoldersQuery(companyId, layer))
  const readers = useQuery(tableReadersQuery(companyId, layer, table))
  const reach = useQuery({
    ...tableMoveReachQuery(companyId, layer, table, to),
    enabled: to !== from,
  })
  // Told here, not after the call: the row or the page that opened the dialog leaves with the old name.
  const send = useMutation({
    ...sendTableMove,
    onSuccess: ({ name }) => {
      notice({ title: t('move.done', { name: sqlNameOf(layer, name) }) })
      props.onDone()
      props.onMoved?.(name)
    },
  })
  const refusal = isRefusal(send.error) ? send.error : refusedBefore(reach)
  if (refusal !== null)
    return <Refusal error={refusal} readers={readers.data ?? []} onDone={props.onDone} />
  // The warning is the condition of the move: without who reads it, and by whom, there is no Mover.
  const ready =
    folders.data !== undefined &&
    readers.isSuccess &&
    !readers.isFetching &&
    reach.isSuccess &&
    !reach.isFetching &&
    to !== from
  const failed = [folders, readers, reach].find((read) => read.isError)
  return (
    <>
      <DialogBody>
        <div className="flex flex-col gap-lg">
          {folders.data === undefined ? (
            // The failure below says why; the root alone would read as the only destination.
            folders.isPending && <Skeleton className="h-24 w-full" />
          ) : (
            <FolderPicker
              label={t('move.to')}
              labelHidden
              choices={folderChoices(layerName(layer), folders.data)}
              value={to}
              onValueChange={(folder) => {
                setTo(folder)
                send.reset()
              }}
            />
          )}
          {to !== from && (
            <Outcome
              from={sqlNameOf(layer, table)}
              to={sqlNameOf(layer, nameIn(to, levelName(table)))}
              reach={reach}
            />
          )}
          {readers.isPending && <Skeleton className="h-6 w-48" />}
          {readers.isSuccess && <Readers readers={readers.data} />}
          {failed !== undefined && (
            <ReadFailure text={sentenceOf(failed.error)} onRetry={() => void failed.refetch()} />
          )}
        </div>
      </DialogBody>
      <DialogFooter>
        {send.isError && (
          <Alert tone="danger">
            {writeFailureText(
              send.error,
              unconfirmedText(t('move.unconfirmedWhat'), t('move.unconfirmedNext')),
            )}
          </Alert>
        )}
        <div className="flex justify-end gap-md">
          <Button onClick={props.onDone}>{t('cancel')}</Button>
          <Button
            variant="primary"
            disabled={!ready || send.isPending}
            onClick={() =>
              send.mutate({ params: { companyId, layer, table }, body: { folder: to, tableId } })
            }
          >
            {t('move.button')}
          </Button>
        </div>
      </DialogFooter>
    </>
  )
}

/** The move of one Prata or Ouro table; `onMoved` gets the new name. */
function MoveTable(
  props: Props & { open: boolean; onOpenChange: (open: boolean) => void },
): ReactNode {
  const { t } = useTranslation('treatment')
  const { layer, table } = props
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        size="fields"
        title={t('move.title')}
        description={t('move.lead', {
          table: sqlNameOf(layer, table),
          layer: layerName(layer),
        })}
      >
        <MoveForm {...props} onDone={() => props.onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

/** For who may not: who makes folders and moves tables, beside the actions they see turned off (web W34, design V29). */
export function WhoMoves() {
  const { t } = useTranslation('treatment')
  const may = useMay()
  if (may.manageDataGrants) return null
  return <p className="text-text-2">{t('move.whoCan')}</p>
}

/**
 * A table page's "Mover", off for who does not manage the data's access and until the list that
 * names the table is read. It keeps the table the page showed when the person pressed it.
 */
export function MoveButton(props: Omit<Props, 'tableId'> & { tableId: MovedTableId | undefined }) {
  const { t } = useTranslation('treatment')
  const may = useMay()
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState<MovedTableId>()
  return (
    <>
      <Button
        disabled={!may.manageDataGrants || props.tableId === undefined}
        onClick={() => {
          setSeen(props.tableId)
          setOpen(true)
        }}
        phoneIcon
        aria-label={t('move.button')}
      >
        <FolderInputIcon className="md:hidden" aria-hidden="true" />
        <span className="max-md:hidden">{t('move.button')}</span>
      </Button>
      {seen !== undefined && (
        <MoveTable {...props} tableId={seen} open={open} onOpenChange={setOpen} />
      )}
    </>
  )
}

/** A row's menu, with "Mover para outra pasta", which `onMove` opens. */
function RowMenu(props: { layer: Props['layer']; table: LakeTableName; onMove: () => void }) {
  const { t } = useTranslation('treatment')
  const may = useMay()
  const label = t('move.more', { table: sqlNameOf(props.layer, props.table) })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={label} />}>
        <MoreHorizontalIcon aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem disabled={!may.manageDataGrants} onClick={props.onMove}>
          {t('move.menu')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The rows' menus of a list and the one Mover they open, which `moveInto` opens with "Para onde"
 * already chosen. The list holds the dialog, not the row: a refusal for a table someone else moved
 * reads the list again, the row leaves, and the dialog stays to say so.
 */
export function useRowMoves(
  companyId: CompanyId,
  layer: Props['layer'],
  idOf: (table: LakeTableName) => MovedTableId | undefined,
) {
  type Asked = { table: LakeTableName; tableId: MovedTableId; into?: LakeFolder }
  const [asked, setAsked] = useState<Asked | null>(null)
  const [open, setOpen] = useState(false)
  function moveInto(table: LakeTableName, into?: LakeFolder) {
    const tableId = idOf(table)
    if (tableId === undefined) return
    setAsked(into === undefined ? { table, tableId } : { table, tableId, into })
    setOpen(true)
  }
  return {
    moveInto,
    menu: (name: LakeTableName) => (
      <RowMenu layer={layer} table={name} onMove={() => moveInto(name)} />
    ),
    dialog: asked !== null && (
      <MoveTable
        key={`${asked.tableId} ${asked.into ?? ''}`}
        companyId={companyId}
        layer={layer}
        table={asked.table}
        tableId={asked.tableId}
        into={asked.into}
        open={open}
        onOpenChange={setOpen}
      />
    ),
  }
}
