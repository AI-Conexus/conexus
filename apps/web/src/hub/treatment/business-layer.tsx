import type { CompanyId, TreatedTable } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import { List, Row } from '../../ui/list.tsx'
import { Skeleton } from '../../ui/skeleton.tsx'
import { ReadFailure } from '../../ui/states.tsx'
import { Approve } from './approve.tsx'
import { useMay } from './may.ts'
import { NewTreatment } from './new-treatment.tsx'
import { useTreatedTables } from './queries.ts'
import { isBad, rowText } from './tests-text.ts'
import { activeLine, NO_TREATMENT, proposalLine, READ_FAILED } from './text.ts'

type Model = Extract<TreatedTable, { layer: 'negocio' }>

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

function Line(props: { companyId: CompanyId; model: Model; tables: readonly TreatedTable[] }) {
  const { companyId, model } = props
  return (
    <Row>
      <div className="flex flex-wrap items-start justify-between gap-md px-sm py-md">
        <div className="flex min-w-0 flex-col gap-xs">
          <Link
            to="/companies/$companyId/data/business/$modelId"
            params={{ companyId, modelId: model.id }}
            className="w-fit break-all font-mono text-fact font-medium underline-offset-2 hover:underline"
          >
            {model.name}
          </Link>
          {model.description !== '' && (
            <span className="break-words text-text-2">{model.description}</span>
          )}
          <Bound model={model} tables={props.tables} />
          {model.proposal !== null && (
            <span className="text-text-2">{proposalLine(model.proposal.number)}</span>
          )}
        </div>
        {model.proposal !== null && (
          <Approve
            companyId={companyId}
            modelId={model.id}
            name={model.name}
            proposal={model.proposal}
          />
        )}
      </div>
    </Row>
  )
}

/** The **Negócio** layer: the treatments of the company, each with its bound version and the proposal that waits for the yes. */
export function BusinessLayer({ companyId }: { companyId: CompanyId }) {
  const may = useMay()
  const treated = useTreatedTables(companyId)
  if (treated.isPending) return <Skeleton className="h-24 w-full" />
  if (treated.isError) {
    return <ReadFailure text={READ_FAILED} onRetry={() => void treated.refetch()} />
  }
  const models = treated.data.tables.filter((table): table is Model => table.layer === 'negocio')
  return (
    <div className="flex flex-col gap-lg">
      {may.proposeTreatment && (
        <div className="flex flex-wrap items-center gap-md">
          <NewTreatment companyId={companyId} />
        </div>
      )}
      {models.length === 0 ? (
        <p className="font-medium">{NO_TREATMENT}</p>
      ) : (
        <List>
          {models.map((model) => (
            <Line key={model.id} companyId={companyId} model={model} tables={treated.data.tables} />
          ))}
        </List>
      )}
    </div>
  )
}
