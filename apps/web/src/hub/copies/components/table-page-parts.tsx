import type { CompanyId, LakeTableSummary, TableRef, TreatedTable } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { PanelRightIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AccessLink } from '../../../components/access-link.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button, buttonVariants } from '../../../components/ui/button.tsx'
import { freshnessText } from '../../../platform/freshness.ts'
import { textOf } from '../../../platform/i18n.ts'
import { levelName, sqlNameOf } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { sendLakeRun } from '../../connectors/api/lake-queries.ts'
import { MissingBadge } from '../../connectors/components/run-badge.tsx'
import { missingText } from '../../connectors/utils/lake-run-sentences.ts'
import { sendTreatmentRun } from '../../treatment/api/queries.ts'
import { MoveButton, WhoMoves } from '../../treatment/components/move-table.tsx'
import { noteOf } from '../../treatment/utils/quality-sentences.ts'
import { runText } from '../../treatment/utils/run-sentences.ts'
import { useMay } from '../utils/member.ts'
import { Failed } from './lake-runs.tsx'
import type { TableView } from './table-page-view.ts'

const route = getRouteApi('/_app/$company/data/$layer/$table')

export function bronzeView(
  table: LakeTableSummary,
  named: readonly LakeTableSummary[],
  system: string,
  slug: TableView['connectionAddress'],
  tablesInRound: number | null,
): TableView {
  const run = table.lastRun
  return {
    layer: 'bronze',
    name: table.name,
    sqlName: sqlNameOf('bronze', table.name),
    label: textOf(table.label),
    description: textOf(table.description),
    columns: table.columns.map((column) => ({
      name: column.name,
      type: column.type,
      description: column.description === null ? null : textOf(column.description),
    })),
    total: table.rows,
    freshness: { kind: 'bronze', lastRun: run },
    failed: run?.outcome === 'ERROR',
    writtenAt: run !== null && run.outcome !== 'RUNNING' ? run.endedAt : null,
    readBy: [],
    from: [],
    generatedBy: null,
    proposal: null,
    partial: null,
    bronze: table,
    treated: null,
    system,
    connectionAddress: slug ?? table.connection.id,
    place: { kind: 'TABLE', layer: 'bronze', id: table.id, name: table.name },
    named,
    tablesInRound,
  }
}

function shownOf(table: TreatedTable) {
  return table.layer === 'gold' ? (table.active ?? table.proposal) : null
}

function fromOf(table: TreatedTable, copy: LakeTableSummary | undefined): readonly TableRef[] {
  if (table.layer === 'gold') return shownOf(table)?.inputs ?? []
  return copy === undefined ? [] : [{ layer: 'bronze', table: copy.name }]
}

function generatedByOf(table: TreatedTable, copy: LakeTableSummary | undefined): string {
  if (table.layer === 'silver') return copy?.name ?? table.name
  const shown = shownOf(table)
  return shown === null ? table.name : `${table.name} · v${shown.number}`
}

function proposalOf(table: TreatedTable): TableView['proposal'] {
  if (table.layer !== 'gold' || table.proposal === null) return null
  return { number: table.proposal.number, name: table.proposal.proposedBy }
}

export function treatedView(
  table: TreatedTable,
  copy: LakeTableSummary | undefined,
  tables: readonly TreatedTable[],
): TableView {
  const layer = table.layer
  return {
    layer,
    name: table.name,
    sqlName: sqlNameOf(layer, table.name),
    label: table.layer === 'silver' ? textOf(table.label) : levelName(table.name),
    description: table.layer === 'silver' ? textOf(table.description) : table.description,
    columns: (table.layer === 'silver' ? table.columns : []).map((column) => ({
      name: column.name,
      type: column.type === null ? null : textOf(column.type),
      description: column.description === null ? null : textOf(column.description),
    })),
    total: table.rows,
    freshness: { kind: layer, lastRun: table.lastRun, lastBuiltAt: table.lastBuiltAt },
    failed: table.lastRun?.status === 'FAILED',
    writtenAt: table.lastBuiltAt ?? table.lastRun?.at ?? null,
    readBy: table.readBy,
    from: fromOf(table, copy),
    generatedBy: generatedByOf(table, copy),
    proposal: proposalOf(table),
    partial: noteOf(table, tables),
    bronze: null,
    treated: table,
    system: null,
    connectionAddress: null,
    place:
      table.layer === 'gold'
        ? { kind: 'TABLE', layer: 'gold', id: table.id, name: table.name }
        : { kind: 'TABLE', layer: 'silver', id: table.id, name: table.name },
    named: [],
    tablesInRound: null,
  }
}

export function TableActions(props: {
  companyId: CompanyId
  view: TableView
  onPanel: () => void
}) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  const may = useMay()
  const navigate = route.useNavigate()
  const runCopy = useMutation(sendLakeRun)
  const bronze = view.bronze
  const consult = (
    <Link
      from="/$company"
      to="/$company/data/explorer"
      search={{ table: view.sqlName }}
      className={buttonVariants({ variant: view.failed ? 'default' : 'primary' })}
    >
      {t('table.consult')}
    </Link>
  )
  return (
    <>
      {view.layer === 'bronze' && may.manageCopies && bronze !== null && (
        <Button
          disabled={runCopy.isPending}
          onClick={() =>
            runCopy.mutate({
              params: { companyId, connectionId: bronze.connection.id },
              body: {},
            })
          }
        >
          {t('table.runNow')}
        </Button>
      )}
      {consult}
      {view.layer !== 'bronze' && (
        <MoveButton
          companyId={companyId}
          layer={view.layer}
          table={view.name}
          onMoved={(name) => void navigate({ params: { table: name }, search: {}, replace: true })}
        />
      )}
      {may.manageDataGrants && <AccessLink may layer={view.layer} table={view.name} />}
      <Button variant="ghost" size="icon" aria-label={t('table.panel')} onClick={props.onPanel}>
        <PanelRightIcon aria-hidden="true" />
      </Button>
    </>
  )
}

function FailureBanner(props: { companyId: CompanyId; view: TableView }) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  const runTreatment = useMutation(sendTreatmentRun)
  if (!view.failed) return null
  return (
    <Alert tone="danger">
      <div className="flex flex-wrap items-center justify-between gap-md">
        {view.bronze?.lastRun?.outcome === 'ERROR' ? (
          <Failed plain run={view.bronze.lastRun} system={view.system ?? ''} tables={view.named} />
        ) : (
          <span>{runText(view.treated?.lastRun ?? null)}</span>
        )}
        {view.layer === 'bronze' && view.connectionAddress !== null ? (
          <Link
            from="/$company"
            to="/$company/integrations/$connection"
            params={{
              connection: view.connectionAddress,
            }}
            className={buttonVariants({ variant: 'primary' })}
          >
            {t('overview.reconnect')}
          </Link>
        ) : (
          <Button
            variant="primary"
            disabled={runTreatment.isPending}
            onClick={() => runTreatment.mutate({ params: { companyId } })}
          >
            {t('overview.reconnect')}
          </Button>
        )}
      </div>
    </Alert>
  )
}

const SEPARATOR = ' · '

/** Why a marked Bronze table is not copied, when its source no longer has it. */
export function missingOf(view: TableView): string | null {
  const bronze = view.bronze
  if (bronze?.missing == null) return null
  return missingText(bronze.missing, bronze, view.system ?? '')
}

export function TableDescription(props: { companyId: CompanyId; view: TableView }) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  const missing = missingOf(view)
  return (
    <div className="flex flex-col gap-xs">
      {missing === null ? (
        <p className="text-text-2">
          {[layerName(view.layer), freshnessText(view.freshness)].join(SEPARATOR)}
        </p>
      ) : (
        <div className="flex flex-col items-start gap-xs">
          <MissingBadge />
          <p className="max-w-message text-text-2">{missing}</p>
        </div>
      )}
      {view.description !== '' && <p className="text-text-2">{view.description}</p>}
      {view.generatedBy !== null && (
        <p className="flex flex-wrap gap-x-xs text-text-2">
          {t('table.generatedBy', { what: view.generatedBy })}
          {view.layer === 'gold' ? (
            <Link
              from="/$company"
              to="/$company/data/treatments/$name"
              params={{ name: view.name }}
              className="underline-offset-2 hover:underline"
            >
              {t('table.openTreatment')}
            </Link>
          ) : (
            <Link
              from="/$company"
              to="/$company/data/treatments"
              className="underline-offset-2 hover:underline"
            >
              {t('table.openTreatment')}
            </Link>
          )}
        </p>
      )}
      {view.proposal !== null && (
        <p className="text-text-2">{t('table.proposalWaiting', view.proposal)}</p>
      )}
      {view.partial !== null && <p className="text-danger-text">{view.partial}</p>}
      {view.layer !== 'bronze' && <WhoMoves />}
      <FailureBanner companyId={companyId} view={view} />
    </div>
  )
}
