import type { CompanyId, LakeTableName, TreatedTable, TreatedTables } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { useParams, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import type { LayerColumn, LayerLevel } from '../../../components/layer-list.tsx'
import { LayerList, RowLink } from '../../../components/layer-list.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'
import { folderOf, sqlNameOf } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { isOpen, sendTreatmentRun, useTreatedTables } from '../api/queries.ts'
import { useMay } from '../utils/may.ts'
import { isBad, rowText } from '../utils/quality-sentences.ts'
import { runTopText } from '../utils/run-sentences.ts'
import { useRowMoves } from './move-table.tsx'
import { StopRun } from './treatment-stop.tsx'

type Treated = Extract<TreatedTable, { layer: 'silver' }>

function columnsOf(
  menu: (name: LakeTableName) => ReactNode,
  tables: TreatedTables['tables'],
): readonly LayerColumn<Treated>[] {
  return [
    {
      id: 'table',
      header: null,
      cell: (table) => (
        <div className="flex flex-col gap-xs">
          <RowLink className="w-fit font-medium">{textOf(table.label)}</RowLink>
          <span className="wrap-anywhere font-mono text-fact text-text-2">
            {sqlNameOf('silver', table.name)}
          </span>
          <span className="break-words text-text-2">{textOf(table.description)}</span>
          <span className={isBad(table) ? 'text-danger-text' : 'text-text-2 tabular-nums'}>
            {rowText(table, tables)}
          </span>
        </div>
      ),
    },
    {
      id: 'move',
      header: null,
      width: 'lg:w-16',
      align: 'right',
      cell: (table) => menu(table.name),
    },
  ]
}

/** Tratar agora, and Parar beside it while a run is open; a request the Hub refuses says its sentence. */
function RunBar(props: { companyId: CompanyId; run: TreatedTables['lastRun'] }) {
  const { companyId, run } = props
  const send = useMutation(sendTreatmentRun)
  const open = isOpen(run)
  const runNow = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(open)
  // Parar leaves with the run; a focus it held goes to the button that starts the next one, not to the body.
  useEffect(() => {
    if (wasOpen.current && !open && document.activeElement === document.body)
      runNow.current?.focus()
    wasOpen.current = open
  }, [open])
  return (
    <div className="flex flex-wrap items-center gap-md">
      <Button
        ref={runNow}
        variant="primary"
        disabled={open || send.isPending}
        onClick={() => send.mutate({ params: { companyId } })}
      >
        {i18n.t('treatment:runNow')}
      </Button>
      {open && <StopRun companyId={companyId} run={run} />}
      {send.isError && (
        <Alert tone="danger" className="basis-full">
          {sentenceOf(send.error)}
        </Alert>
      )}
    </div>
  )
}

/** The **Prata** layer, or one of its folders: the tables the Hub writes after each copy; the top has the last run. */
export function TreatedLayer({ companyId, level }: { companyId: CompanyId; level: LayerLevel }) {
  const may = useMay()
  const router = useRouter()
  const { company } = useParams({ from: '/_app/$company' })
  const treated = useTreatedTables(companyId)
  const moves = useRowMoves(companyId, 'silver')
  if (treated.isPending) return <Skeleton className="h-24 w-full" />
  if (treated.isError) {
    return (
      <ReadFailure text={i18n.t('treatment:readFailed')} onRetry={() => void treated.refetch()} />
    )
  }
  const { lake, lastRun, tables } = treated.data
  if (lake === 'OUTDATED') return <p className="font-medium">{i18n.t('treatment:outdatedLake')}</p>
  const rows = tables.filter(
    (table): table is Treated => table.layer === 'silver' && folderOf(table.name) === level.folder,
  )
  const atTop = level.folder === null
  const top = atTop ? runTopText(lastRun) : null
  return (
    <div className="flex flex-col gap-lg">
      {atTop && may.approveTreatment && <RunBar companyId={companyId} run={lastRun} />}
      {top !== null &&
        (lastRun?.state === 'FAILED' ? (
          <Alert tone="danger">{top}</Alert>
        ) : (
          <p className="text-text-2">{top}</p>
        ))}
      {moves.dialog}
      <LayerList
        label={layerName('silver')}
        folders={level.folders}
        rows={rows}
        columns={columnsOf(moves.menu, tables)}
        rowKey={(table) => table.name}
        rowHref={(table) =>
          router.buildLocation({
            to: '/$company/data/$layer/$table',
            params: { company, layer: 'silver', table: table.name },
          }).href
        }
        empty={atTop ? <Empty>{i18n.t('treatment:noTreated')}</Empty> : level.emptyFolder}
      />
    </div>
  )
}
