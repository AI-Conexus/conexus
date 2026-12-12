import type { CompanyId, LakeTableName, TreatedTable } from '@conexus/hub-api'
import { useParams, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { LayerColumn, LayerLevel } from '../../../components/layer-list.tsx'
import { LayerList, RowLink } from '../../../components/layer-list.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { i18n } from '../../../platform/i18n.ts'
import { folderOf, sqlNameOf } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { useIsMobile } from '../../../platform/use-mobile.ts'
import { useTreatedTables } from '../api/queries.ts'
import { useMay } from '../utils/may.ts'
import { isBad, rowText } from '../utils/quality-sentences.ts'
import { activeLine, proposalLine } from '../utils/run-sentences.ts'
import { Approve } from './approve.tsx'
import { useRowMoves } from './move-table.tsx'
import { NewTreatment } from './new-treatment.tsx'

type Model = Extract<TreatedTable, { layer: 'gold' }>

/**
 * The bound version and what its last run left: one line when it built, the run on a line of its own,
 * in red, when it held or failed.
 */
function Bound(props: { model: Model; tables: readonly TreatedTable[] }) {
  const { model, tables } = props
  if (model.active === null) return null
  const run = model.lastRun === null ? null : rowText(model, tables)
  const apart = isBad(model)
  const line = activeLine(model.active)
  return (
    <>
      <span className="text-text-2 tabular-nums">
        {apart || run === null ? line : `${line} · ${run}`}
      </span>
      {apart && <span className="text-danger-text tabular-nums">{run}</span>}
    </>
  )
}

function Name(props: { companyId: CompanyId; model: Model; tables: readonly TreatedTable[] }) {
  const { model } = props
  const phone = useIsMobile()
  return (
    <div className="flex min-w-0 flex-col items-start gap-xs">
      <RowLink className="break-all font-mono text-fact font-medium">
        {sqlNameOf('gold', model.name)}
      </RowLink>
      {model.description !== '' && (
        <span className="break-words text-text-2">{model.description}</span>
      )}
      <Bound model={model} tables={props.tables} />
      {model.proposal !== null && (
        <span className="text-text-2">{proposalLine(model.proposal.number)}</span>
      )}
      {phone && <Waiting companyId={props.companyId} model={model} />}
    </div>
  )
}

/** The yes a proposal waits for. */
function Waiting({ companyId, model }: { companyId: CompanyId; model: Model }) {
  return model.proposal === null ? null : (
    <Approve companyId={companyId} modelId={model.id} name={model.name} proposal={model.proposal} />
  )
}

function columnsOf(
  companyId: CompanyId,
  menu: (name: LakeTableName) => ReactNode,
  tables: readonly TreatedTable[],
): readonly LayerColumn<Model>[] {
  return [
    {
      id: 'treatment',
      header: null,
      cell: (model) => <Name companyId={companyId} model={model} tables={tables} />,
    },
    {
      id: 'approval',
      header: null,
      leavesOnPhone: true,
      width: 'lg:w-52',
      align: 'right',
      cell: (model) => <Waiting companyId={companyId} model={model} />,
    },
    {
      id: 'move',
      header: null,
      width: 'lg:w-16',
      align: 'right',
      cell: (model) => menu(model.name),
    },
  ]
}

/** The **Ouro** layer, or one of its folders: the treatments, each with its bound version and the proposal that waits for the yes. */
export function BusinessLayer({ companyId, level }: { companyId: CompanyId; level: LayerLevel }) {
  const may = useMay()
  const router = useRouter()
  const { company } = useParams({ from: '/_app/$company' })
  const treated = useTreatedTables(companyId)
  const moves = useRowMoves(companyId, 'gold')
  if (treated.isPending) return <Skeleton className="h-24 w-full" />
  if (treated.isError) {
    return (
      <ReadFailure text={i18n.t('treatment:readFailed')} onRetry={() => void treated.refetch()} />
    )
  }
  const models = treated.data.tables.filter(
    (table): table is Model => table.layer === 'gold' && folderOf(table.name) === level.folder,
  )
  const atTop = level.folder === null
  return (
    <div className="flex flex-col gap-lg">
      {atTop && may.proposeTreatment && (
        <div className="flex flex-wrap items-center gap-md">
          <NewTreatment companyId={companyId} />
        </div>
      )}
      {moves.dialog}
      <LayerList
        label={layerName('gold')}
        folders={level.folders}
        rows={models}
        columns={columnsOf(companyId, moves.menu, treated.data.tables)}
        rowKey={(model) => model.id}
        rowHref={(model) =>
          router.buildLocation({
            to: '/$company/data/$layer/$table',
            params: { company, layer: 'gold', table: model.name },
          }).href
        }
        empty={
          atTop ? (
            <p className="font-medium">{i18n.t('treatment:noTreatment')}</p>
          ) : (
            level.emptyFolder
          )
        }
      />
    </div>
  )
}
