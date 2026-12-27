import type {
  CompanyId,
  LakeTableName,
  LakeTableSummary,
  MovedTableId,
  TableRef,
  TreatedTable,
} from '@conexus/contracts'
import { Link, useParams } from '@tanstack/react-router'
import { PanelRightIcon, SquareFunctionIcon, SquareTerminalIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AccessLink } from '../../../components/access-link.tsx'
import { LayerGlyph } from '../../../components/layer-glyph.tsx'
import { AlertBox } from '../../../components/ui/alert.tsx'
import { Button, buttonVariants } from '../../../components/ui/button.tsx'
import { cn } from '../../../lib/cn.ts'
import { freshnessText, lastTone } from '../../../lib/freshness.ts'
import { i18n, textOf } from '../../../lib/i18n.ts'
import { levelName, sqlNameOf } from '../../../lib/lake-folders.ts'
import { MissingBadge } from '../../connectors/components/run-badge.tsx'
import { missingText } from '../../connectors/utils/lake-run-sentences.ts'
import { MoveButton, WhoMoves } from '../../transformation/components/move-table.tsx'
import { TreatedNotice } from '../../transformation/components/treated-notice.tsx'
import { noticeOf } from '../../transformation/utils/quality-sentences.ts'
import { useMay } from '../utils/member.ts'
import { Failed } from './lake-runs.tsx'
import { RemedyLink } from './remedy-link.tsx'
import { RunCopy, TreatedRun } from './table-page-run.tsx'
import type { ListedView, TableView } from './table-page-view.ts'

export function bronzeView(
  table: LakeTableSummary,
  named: readonly LakeTableSummary[],
  system: string,
  connection: TableView['connection'],
  tablesInRound: number | null,
  readBy: TableView['readBy'],
): ListedView {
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
    bytes: table.bytes,
    created: table.created,
    freshness: { kind: 'bronze', lastRun: run },
    failed: run?.outcome === 'ERROR',
    readBy,
    from: [],
    generatedBy: null,
    proposal: null,
    notice: null,
    bronze: table,
    treated: null,
    system,
    connection,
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

/** "venda v2 · lê silver.notas": the treatment that writes the table, its version and what it reads. */
function generatedByOf(table: TreatedTable, copy: LakeTableSummary | undefined): string {
  const reads = fromOf(table, copy)
    .map((ref) => sqlNameOf(ref.layer, ref.table))
    .join(', ')
  if (table.layer === 'silver') return i18n.t('copies:table.generatedBySilver', { reads })
  const shown = shownOf(table)
  if (shown === null) return table.name
  return i18n.t('copies:table.generatedByGold', { name: table.name, number: shown.number, reads })
}

function proposalOf(table: TreatedTable): TableView['proposal'] {
  if (table.layer !== 'gold' || table.proposal === null) return null
  return { number: table.proposal.number, name: table.proposal.proposedBy }
}

export function treatedView(
  table: TreatedTable,
  copy: LakeTableSummary | undefined,
  tables: readonly TreatedTable[],
): ListedView {
  const layer = table.layer
  const notice = noticeOf(table, tables)
  const failed = notice?.kind === 'failed'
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
    bytes: table.bytes,
    created: table.created,
    freshness: { kind: layer, lastRun: table.lastRun, lastBuiltAt: table.lastBuiltAt },
    failed,
    readBy: table.readBy,
    from: fromOf(table, copy),
    generatedBy: generatedByOf(table, copy),
    proposal: proposalOf(table),
    notice,
    bronze: null,
    treated: table,
    system: null,
    connection: null,
    place:
      table.layer === 'gold'
        ? { kind: 'TABLE', layer: 'gold', id: table.id, name: table.name }
        : { kind: 'TABLE', layer: 'silver', id: table.id, name: table.name },
    named: [],
    tablesInRound: null,
  }
}

/** Abrir o tratamento: an Ouro table's own treatment, or a Prata table's row in the Tratamentos list. */
function OpenTreatment({ view }: { view: TableView }) {
  const { t } = useTranslation('copies')
  const may = useMay()
  // On a phone the header is one line of actions: every one but the main one is its icon (#2291).
  const look = buttonVariants({ variant: 'default', phoneIcon: true })
  const name = t('table.openTreatment')
  const label = (
    <>
      <SquareFunctionIcon aria-hidden="true" />
      <span className="max-md:hidden">{name}</span>
    </>
  )
  // The treatments are read only by who proposes them: to the rest there is nothing to open.
  if (view.layer === 'bronze' || !may.proposeTreatment) return null
  if (view.layer === 'gold') {
    return (
      <Link
        from="/$company"
        to="/$company/data/treatments/$name"
        params={{ name: view.name }}
        className={look}
        aria-label={name}
      >
        {label}
      </Link>
    )
  }
  return (
    <Link
      from="/$company"
      to="/$company/data/treatments"
      hash={view.name}
      className={look}
      aria-label={name}
    >
      {label}
    </Link>
  )
}

export function TableActions(props: {
  companyId: CompanyId
  view: TableView
  /** Whether the details panel is open: its button opens and closes it. */
  panel: boolean
  onPanel: () => void
  onMove: (table: LakeTableName, tableId: MovedTableId) => void
}) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  const may = useMay()
  const consult = (
    <Link
      from="/$company"
      to="/$company/data/queries"
      search={{ table: view.sqlName }}
      className={buttonVariants({ variant: view.failed ? 'default' : 'primary' })}
    >
      <SquareTerminalIcon aria-hidden="true" />
      {t('table.consult')}
    </Link>
  )
  return (
    <>
      <RunCopy companyId={companyId} view={view} />
      <OpenTreatment view={view} />
      {consult}
      {view.layer !== 'bronze' && (
        <MoveButton
          tableId={view.treated?.id}
          onMove={(tableId) => props.onMove(view.name, tableId)}
        />
      )}
      {may.manageDataGrants && <AccessLink may layer={view.layer} table={view.name} phoneIcon />}
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('table.panel')}
        aria-expanded={props.panel}
        onClick={props.onPanel}
      >
        <PanelRightIcon aria-hidden="true" />
      </Button>
    </>
  )
}

/** What stopped the table, under the tab strip on every tab, with what brings it back (#2192, capture r3-tabela-bruta-falha). */
export function FailureBanner(props: { companyId: CompanyId; view: TableView }) {
  const { companyId, view } = props
  const may = useMay()
  const { company } = useParams({ from: '/_app/$company' })
  if (!view.failed) return null
  // A copy's reason is on the copy's list; a treatment's, on the list only its readers get.
  if (view.layer === 'bronze' && view.bronze === null) return null
  if (view.layer !== 'bronze' && view.notice === null && !may.approveTreatment) return null
  if (view.notice !== null) {
    return (
      <TreatedNotice notice={view.notice}>
        <TreatedRun companyId={companyId} />
      </TreatedNotice>
    )
  }
  return (
    <AlertBox>
      {view.bronze?.lastRun?.outcome === 'ERROR' && (
        <Failed run={view.bronze.lastRun} system={view.system ?? ''} tables={view.named} />
      )}
      {view.layer === 'bronze' && view.connection !== null ? (
        <RemedyLink company={company} connection={view.connection} />
      ) : (
        <TreatedRun companyId={companyId} />
      )}
    </AlertBox>
  )
}

const SEPARATOR = ' · '

const DOT_OF = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  neutral: 'bg-text-2',
}

/** The state's colour before its word, which says it too (design V35). */
function StateDot(props: { tone: keyof typeof DOT_OF }) {
  return (
    <span
      data-slot="state-dot"
      data-tone={props.tone}
      aria-hidden="true"
      className={cn('size-1.5 shrink-0 rounded-pill', DOT_OF[props.tone])}
    />
  )
}

/** Why a marked Bronze table is not copied, when its source no longer has it. */
export function missingOf(view: TableView): string | null {
  const bronze = view.bronze
  if (bronze?.missing == null) return null
  return missingText(bronze.missing, bronze, view.system ?? '')
}

export function TableDescription(props: { view: TableView; written: string | null }) {
  const { t: common } = useTranslation('common')
  const { t } = useTranslation('copies')
  const { view } = props
  const missing = missingOf(view)
  return (
    <div className="flex flex-col gap-xs">
      {missing === null ? (
        <p className="flex flex-wrap items-center gap-x-xs text-text-2">
          <LayerGlyph layer={view.layer} />
          <span className="ml-xs inline-flex items-center gap-xs">
            <StateDot tone={lastTone(view.freshness)} />
            <span>
              {freshnessText(view.freshness)}
              {props.written !== null &&
                SEPARATOR + common('grid.written', { clock: props.written })}
            </span>
          </span>
        </p>
      ) : (
        <div className="flex flex-col items-start gap-xs">
          <MissingBadge />
          <p className="max-w-message text-text-2">{missing}</p>
        </div>
      )}
      {view.description !== '' && <p className="text-text-2">{view.description}</p>}
      {view.proposal !== null && (
        <p className="text-text-2">{t('table.proposalWaiting', view.proposal)}</p>
      )}
      {view.notice?.kind === 'note' && <TreatedNotice notice={view.notice} />}
      {view.layer !== 'bronze' && <WhoMoves />}
    </div>
  )
}
