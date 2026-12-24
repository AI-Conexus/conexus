import type { CompanyId, LakeTableSummary, TableRef, TreatedTable } from '@conexus/hub-api'
import { getRouteApi, Link } from '@tanstack/react-router'
import { PanelRightIcon, SquareFunctionIcon, SquareTerminalIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AccessLink } from '../../../components/access-link.tsx'
import { LayerGlyph } from '../../../components/layer-glyph.tsx'
import { AlertBox } from '../../../components/ui/alert.tsx'
import { Button, buttonVariants } from '../../../components/ui/button.tsx'
import { freshnessText } from '../../../platform/freshness.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'
import { levelName, sqlNameOf } from '../../../platform/lake-folders.ts'
import { MissingBadge } from '../../connectors/components/run-badge.tsx'
import { missingText } from '../../connectors/utils/lake-run-sentences.ts'
import { MoveButton, WhoMoves } from '../../treatment/components/move-table.tsx'
import { TreatedNotice } from '../../treatment/components/treated-notice.tsx'
import { noticeOf } from '../../treatment/utils/quality-sentences.ts'
import { useMay } from '../utils/member.ts'
import { Failed } from './lake-runs.tsx'
import { RunCopy, TreatedRun } from './table-page-run.tsx'
import type { TableView } from './table-page-view.ts'

const route = getRouteApi('/_app/$company/data/$layer/$table')

export function bronzeView(
  table: LakeTableSummary,
  named: readonly LakeTableSummary[],
  system: string,
  slug: TableView['connectionAddress'],
  tablesInRound: number | null,
  readBy: TableView['readBy'],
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
    bytes: table.bytes,
    created: table.created,
    freshness: { kind: 'bronze', lastRun: run },
    failed: run?.outcome === 'ERROR',
    writtenAt: run?.outcome === 'COMPLETE' ? run.endedAt : null,
    readBy,
    from: [],
    generatedBy: null,
    proposal: null,
    notice: null,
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
): TableView {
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
    // The Hub sends lastBuiltAt only while a run holds the table; a run that built it wrote it then.
    writtenAt: table.lastRun?.status === 'BUILT' ? table.lastRun.at : table.lastBuiltAt,
    readBy: table.readBy,
    from: fromOf(table, copy),
    generatedBy: generatedByOf(table, copy),
    proposal: proposalOf(table),
    notice,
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
}) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  const may = useMay()
  const navigate = route.useNavigate()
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
          companyId={companyId}
          layer={view.layer}
          table={view.name}
          onMoved={(name) => void navigate({ params: { table: name }, search: {}, replace: true })}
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
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  const may = useMay()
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
        <TreatedRun companyId={companyId} />
      )}
    </AlertBox>
  )
}

const SEPARATOR = ' · '

/** Why a marked Bronze table is not copied, when its source no longer has it. */
export function missingOf(view: TableView): string | null {
  const bronze = view.bronze
  if (bronze?.missing == null) return null
  return missingText(bronze.missing, bronze, view.system ?? '')
}

export function TableDescription(props: { view: TableView }) {
  const { t } = useTranslation('copies')
  const { view } = props
  const missing = missingOf(view)
  return (
    <div className="flex flex-col gap-xs">
      {missing === null ? (
        <p className="flex flex-wrap items-center gap-x-xs text-text-2">
          <LayerGlyph layer={view.layer} />
          <span>{SEPARATOR + freshnessText(view.freshness)}</span>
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
