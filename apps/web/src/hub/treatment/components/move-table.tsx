import type {
  CompanyId,
  LakeFolder,
  LakeLayer,
  LakeTableName,
  MovedTableId,
  ReachTarget,
  TableReader,
} from '@conexus/contracts'
import { getLakeTable, getTableMoveReach } from '@conexus/contracts'
import type { UseQueryResult } from '@tanstack/react-query'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { TFunction } from 'i18next'
import { ArrowRightIcon, FolderInputIcon, InfoIcon, MoreHorizontalIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { FolderPicker, folderChoices } from '../../../components/folder-picker.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button, buttonVariants, textLink } from '../../../components/ui/button.tsx'
import { Dialog, DialogBody, DialogContent, DialogFooter } from '../../../components/ui/dialog.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu.tsx'
import { useNotice } from '../../../components/ui/notice.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import {
  hubQueryPrefix,
  isNotFound,
  sentenceOf,
  unconfirmedText,
  writeFailureText,
} from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { folderOf, levelName, nameIn, sqlNameOf } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { GONE } from '../../../platform/use-edit.ts'
import {
  sendTableMove,
  tableFoldersQuery,
  tableMoveReachQuery,
  tableReadersQuery,
} from '../api/queries.ts'
import { useMay } from '../utils/may.ts'
import { isRefusal, OF_THE_FOLDER, Reason, Refusal, refusedBefore } from './move-refusal.tsx'

type Props = {
  companyId: CompanyId
  layer: Exclude<LakeLayer, 'bronze'>
  table: LakeTableName
  /** The table the person saw under that name: the Hub moves that one, or none. */
  tableId: MovedTableId
  onMoved?: ((name: LakeTableName) => void) | undefined
  /** After "Ver como está agora", where the screen behind does not follow the table by itself. */
  onSee?: (() => void) | undefined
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
      className={`${textLink} page-mark break-all font-mono text-fact`}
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

/** The reads behind the warning of a move to `to`, the move itself, and what the Hub refuses. */
function useMove(
  props: Props & { onDone: () => void },
  from: ReturnType<typeof folderOf>,
  to: ReturnType<typeof folderOf>,
) {
  const { companyId, layer, table } = props
  const { t } = useTranslation('treatment')
  const notice = useNotice()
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
  // The table's own read answering that it is not there is the table gone from under the window.
  const left = isNotFound(readers.error) && send.isIdle
  const refusal = isRefusal(send.error) ? send.error : left ? GONE : refusedBefore(reach)
  const ofTheFolder = refusal !== null && OF_THE_FOLDER.has(refusal.code) ? refusal : null
  // The warning is the condition of the move: without who reads it, and by whom, there is no Mover.
  const ready =
    folders.data !== undefined &&
    readers.isSuccess &&
    !readers.isFetching &&
    reach.isSuccess &&
    !reach.isFetching &&
    to !== from
  // A refused folder is said by its reason; a read that failed offers to read again.
  const failed = [folders, readers, ...(ofTheFolder === null ? [reach] : [])].find(
    (read) => read.isError,
  )
  return { folders, readers, reach, send, refusal, ofTheFolder, ready, failed }
}

function MoveForm(props: Props & { onDone: () => void }) {
  const { companyId, layer, table, tableId } = props
  const { t } = useTranslation('treatment')
  const from = folderOf(table)
  const [to, setTo] = useState(props.into ?? from)
  const { folders, readers, reach, send, refusal, ofTheFolder, ready, failed } = useMove(
    props,
    from,
    to,
  )
  if (refusal !== null && ofTheFolder === null) {
    return (
      <Refusal
        left={[
          tableReadersQuery(companyId, layer, table).queryKey,
          hubQueryPrefix(getTableMoveReach, { companyId, layer, table }),
          // The table page's own read of the old name, on screen until the page follows the table.
          hubQueryPrefix(getLakeTable, { companyId, layer, table }),
        ]}
        error={refusal}
        readers={readers.data ?? []}
        onDone={props.onDone}
        onSee={() => {
          props.onDone()
          props.onSee?.()
        }}
      />
    )
  }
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
          {ofTheFolder !== null && <Reason error={ofTheFolder} readers={readers.data ?? []} />}
          {to !== from && ofTheFolder === null && (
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
        {send.isError && ofTheFolder === null && (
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
 * names the table is read. `onMove` opens the window on the table the page showed when pressed.
 */
export function MoveButton(props: {
  tableId: MovedTableId | undefined
  onMove: (tableId: MovedTableId) => void
}) {
  const { t } = useTranslation('treatment')
  const may = useMay()
  const { tableId } = props
  return (
    <Button
      disabled={!may.manageDataGrants || tableId === undefined}
      onClick={() => {
        if (tableId !== undefined) props.onMove(tableId)
      }}
      phoneIcon
      aria-label={t('move.button')}
    >
      <FolderInputIcon className="md:hidden" aria-hidden="true" />
      <span className="max-md:hidden">{t('move.button')}</span>
    </Button>
  )
}

/** A row's menu, with "Mover para outra pasta", which `onMove` opens. */
export function RowMoveMenu(props: {
  layer: Props['layer']
  table: LakeTableName
  onMove: () => void
}) {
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
 * The one Mover of a screen, which `moveInto` opens with "Para onde" already chosen when given. The
 * screen holds it above everything that leaves with the table's name, a row, a folder or the page,
 * so the window stays to say that someone else moved the table (card #2472).
 */
export function useMoveWindow(
  companyId: CompanyId,
  layer: Props['layer'],
  after: Readonly<{
    onMoved?: (name: LakeTableName) => void
    onSee?: (table: LakeTableName) => void
  }>,
) {
  type Asked = { table: LakeTableName; tableId: MovedTableId; into?: LakeFolder }
  const [asked, setAsked] = useState<Asked | null>(null)
  const [open, setOpen] = useState(false)
  function moveInto(table: LakeTableName, tableId: MovedTableId, into?: LakeFolder) {
    setAsked(into === undefined ? { table, tableId } : { table, tableId, into })
    setOpen(true)
  }
  return {
    moveInto,
    dialog: asked !== null && (
      <MoveTable
        key={`${asked.tableId} ${asked.into ?? ''}`}
        companyId={companyId}
        layer={layer}
        table={asked.table}
        tableId={asked.tableId}
        into={asked.into}
        onMoved={after.onMoved}
        onSee={after.onSee && (() => after.onSee?.(asked.table))}
        open={open}
        onOpenChange={setOpen}
      />
    ),
  }
}
