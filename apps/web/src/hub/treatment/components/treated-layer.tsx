import type {
  CompanyId,
  Connection,
  ConnectorEntry,
  TreatedTable,
  TreatedTables,
} from '@conexus/hub-api'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useParams, useRouter } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import type { LayerColumn } from '../../../components/layer-list.tsx'
import { LayerList, RowLink } from '../../../components/layer-list.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { connectorName } from '../../connectors/utils/connection-sentences.ts'
import { isOpen, sendTreatmentRun, useTreatedTables } from '../api/queries.ts'
import { useMay } from '../utils/may.ts'
import { isBad, rowText } from '../utils/quality-sentences.ts'
import { runTopText } from '../utils/run-sentences.ts'
import { StopRun } from './treatment-stop.tsx'

type Treated = Extract<TreatedTable, { layer: 'silver' }>

function columnsOf(tables: TreatedTables['tables']): readonly LayerColumn<Treated>[] {
  return [
    {
      id: 'table',
      header: null,
      cell: (table) => (
        <div className="flex flex-col gap-xs">
          <RowLink className="w-fit font-medium">{textOf(table.label)}</RowLink>
          <span className="wrap-anywhere font-mono text-fact text-text-2">{table.name}</span>
          <span className="break-words text-text-2">{textOf(table.description)}</span>
          <span className={isBad(table) ? 'text-danger-text' : 'text-text-2 tabular-nums'}>
            {rowText(table, tables)}
          </span>
        </div>
      ),
    },
  ]
}

/** The system and the connection a group of tables came from: "Sankhya · Matriz". */
function groupName(
  data: Readonly<{ connections: readonly Connection[]; connectors: readonly ConnectorEntry[] }>,
  id: Treated['connectionId'],
): string {
  const connection = data.connections.find((one) => one.id === id)
  if (connection === undefined) return ''
  return `${connectorName(data.connectors, connection.connector)} · ${connection.name}`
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

/** The **Prata** layer: the tables the Hub writes after each copy, by system, with the last run on top. */
export function TreatedLayer({ companyId }: { companyId: CompanyId }) {
  const may = useMay()
  const router = useRouter()
  const { company } = useParams({ from: '/_app/$company' })
  const treated = useTreatedTables(companyId)
  const connections = useQuery(connectionsQuery(companyId))
  if (treated.isPending || connections.isPending) return <Skeleton className="h-24 w-full" />
  if (treated.isError || connections.isError) {
    const failed = treated.isError ? treated : connections
    return (
      <ReadFailure text={i18n.t('treatment:readFailed')} onRetry={() => void failed.refetch()} />
    )
  }
  const { lake, lastRun, tables } = treated.data
  if (lake === 'OUTDATED') return <p className="font-medium">{i18n.t('treatment:outdatedLake')}</p>
  const rows = tables.filter((table): table is Treated => table.layer === 'silver')
  const top = runTopText(lastRun)
  return (
    <div className="flex flex-col gap-lg">
      {may.approveTreatment && <RunBar companyId={companyId} run={lastRun} />}
      {top !== null &&
        (lastRun?.state === 'FAILED' ? (
          <Alert tone="danger">{top}</Alert>
        ) : (
          <p className="text-text-2">{top}</p>
        ))}
      {rows.length === 0 && <Empty>{i18n.t('treatment:noTreated')}</Empty>}
      {[...new Set(rows.map((table) => table.connectionId))].map((id) => (
        <section key={id} className="flex flex-col gap-sm">
          <h2 className="font-medium">{groupName(connections.data, id)}</h2>
          <LayerList
            label={groupName(connections.data, id)}
            rows={rows.filter((table) => table.connectionId === id)}
            columns={columnsOf(tables)}
            rowKey={(table) => table.name}
            rowHref={(table) =>
              router.buildLocation({
                to: '/$company/data/treated/$name',
                params: { company, name: table.name },
              }).href
            }
            // A group is born of its tables: with none, the layer's own notice stands above.
            empty={null}
          />
        </section>
      ))}
    </div>
  )
}
