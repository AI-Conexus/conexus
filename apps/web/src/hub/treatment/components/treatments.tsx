import type { CompanyId, TreatedTable, TreatedTables } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../components/ui/table.tsx'
import { clockOf, dayMonthAndHour } from '../../../platform/dates.ts'
import { freshnessText } from '../../../platform/freshness.ts'
import { textOf } from '../../../platform/i18n.ts'
import { sqlNameOf } from '../../../platform/lake-folders.ts'
import { copiedTablesQuery, isOpen, useTreatedTables } from '../api/queries.ts'
import { useMay } from '../utils/may.ts'
import { refText, runTopText } from '../utils/run-sentences.ts'
import { NewTreatment } from './new-treatment.tsx'
import { RunBar } from './run-bar.tsx'

const companyRoute = getRouteApi('/_app/$company')
const SEPARATOR = ' · '
const NONE = '—'
type Silver = Extract<TreatedTable, { layer: 'silver' }>
type Gold = Extract<TreatedTable, { layer: 'gold' }>

/** The proposals waiting for the yes, at the top: the table, the version, who and when. */
function Waiting(props: { waiting: readonly Gold[] }) {
  const { t } = useTranslation('treatment')
  const { company } = companyRoute.useParams()
  if (props.waiting.length === 0) return null
  return (
    <section aria-label={t('page.waitsApproval')} className="flex min-w-0 flex-col gap-sm">
      <h2 className="text-label font-semibold">{t('page.waitsApproval')}</h2>
      <div className="flex min-w-0 flex-col rounded-card bg-raised shadow-1">
        {props.waiting.map((model) =>
          model.proposal === null ? null : (
            <Link
              key={model.id}
              from="/$company"
              to="/$company/data/treatments/$name"
              params={{ company, name: model.name }}
              className="flex min-h-row flex-wrap items-center justify-between gap-md rounded-control px-sm py-sm hover:bg-surface-3"
            >
              <span className="font-mono text-fact">{sqlNameOf('gold', model.name)}</span>
              <span className="flex flex-wrap items-center gap-sm text-label text-text-2">
                <Badge tone="warning">{t('page.waitsApproval')}</Badge>
                {t('page.proposalBy', {
                  number: model.proposal.number,
                  name: model.proposal.proposedBy,
                  when: dayMonthAndHour(model.proposal.proposedAt),
                })}
              </span>
            </Link>
          ),
        )}
      </div>
    </section>
  )
}

/** The batch run's line beside "Do Bronze à Prata": running, stopped, failed, or when it last ran. */
function batchLine(run: TreatedTables['lastRun']): string | null {
  if (run === null || isOpen(run) || run.state === 'DONE') return null
  return runTopText(run)
}

function Batch(props: { companyId: CompanyId; run: TreatedTables['lastRun'] }) {
  const { t } = useTranslation('treatment')
  const may = useMay()
  const { run } = props
  const stopped = batchLine(run)
  return (
    <div className="flex flex-wrap items-center gap-md">
      {isOpen(run) && <span className="text-text-2">{t('page.running')}</span>}
      {run?.state === 'DONE' && (
        <span className="text-text-2">{t('page.lastRunAt', { clock: clockOf(run.at) })}</span>
      )}
      {stopped !== null && (
        <span
          role={run?.state === 'FAILED' ? 'alert' : undefined}
          className={run?.state === 'FAILED' ? 'text-danger-text' : 'text-text-2'}
        >
          {stopped}
        </span>
      )}
      {may.approveTreatment && <RunBar companyId={props.companyId} run={run} />}
    </div>
  )
}

function ListTable(props: { label: string; children: ReactNode }) {
  const { t } = useTranslation('treatment')
  return (
    <Table aria-label={props.label}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('page.columnTreatment')}</TableHead>
          <TableHead>{t('page.columnReadsFrom')}</TableHead>
          <TableHead>{t('page.columnVersion')}</TableHead>
          <TableHead>{t('page.columnLast')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>{props.children}</TableBody>
    </Table>
  )
}

function lastOf(table: TreatedTable): string {
  return freshnessText({
    kind: table.layer,
    lastRun: table.lastRun,
    lastBuiltAt: table.lastBuiltAt,
  })
}

function SilverRow(props: { table: Silver; readsFrom: string }) {
  const { table } = props
  const { company } = companyRoute.useParams()
  return (
    <TableRow>
      <TableCell className="whitespace-normal">
        <Link
          from="/$company"
          to="/$company/data/$layer/$table"
          params={{ company, layer: 'silver', table: table.name }}
          className="font-medium underline-offset-2 hover:underline"
        >
          {textOf(table.label)}
        </Link>
        <span className="block font-mono text-fact text-text-2">
          {sqlNameOf('silver', table.name)}
        </span>
      </TableCell>
      <TableCell>
        <span className="font-mono text-fact">{props.readsFrom}</span>
      </TableCell>
      <TableCell>{NONE}</TableCell>
      <TableCell className="whitespace-normal">
        <span className="text-text-2">{lastOf(table)}</span>
      </TableCell>
    </TableRow>
  )
}

function GoldRow(props: { model: Gold; tables: readonly TreatedTable[] }) {
  const { t } = useTranslation('treatment')
  const { company } = companyRoute.useParams()
  const { model } = props
  const shown = model.active ?? model.proposal
  function labelOf(table: string): string | null {
    const found = props.tables.find((one) => one.layer === 'silver' && one.name === table)
    return found?.layer === 'silver' ? textOf(found.label) : null
  }
  return (
    <TableRow>
      <TableCell className="whitespace-normal">
        <Link
          from="/$company"
          to="/$company/data/treatments/$name"
          params={{ company, name: model.name }}
          className="font-mono text-fact font-medium underline-offset-2 hover:underline"
        >
          {sqlNameOf('gold', model.name)}
        </Link>
        {model.description !== '' && <span className="block text-text-2">{model.description}</span>}
      </TableCell>
      <TableCell className="whitespace-normal">
        {shown === null || shown.inputs.length === 0
          ? t('nothingRead')
          : shown.inputs.map((input) => (
              <span key={`${input.layer}.${input.table}`} className="block font-mono text-fact">
                {refText(input, input.layer === 'silver' ? labelOf(input.table) : null)}
                <span className="text-text-2">
                  {SEPARATOR}
                  {sqlNameOf(input.layer, input.table)}
                </span>
              </span>
            ))}
      </TableCell>
      <TableCell className="whitespace-normal">
        <span className="flex flex-wrap items-center gap-sm">
          {model.active !== null && (
            <span>{t('version.number', { number: model.active.number })}</span>
          )}
          {model.proposal !== null && (
            <Badge tone="warning">
              {t('page.versionWaiting', { number: model.proposal.number })}
            </Badge>
          )}
          {model.active === null && model.proposal === null && <span>{NONE}</span>}
        </span>
      </TableCell>
      <TableCell className="whitespace-normal">
        <span className="text-text-2">{lastOf(model)}</span>
      </TableCell>
    </TableRow>
  )
}

function Lists(props: { companyId: CompanyId; data: TreatedTables }) {
  const { t } = useTranslation('treatment')
  const { data } = props
  const copied = useQuery(copiedTablesQuery(props.companyId)).data ?? []
  const silver = data.tables.filter((one): one is Silver => one.layer === 'silver')
  const gold = data.tables.filter((one): one is Gold => one.layer === 'gold')
  return (
    <>
      <Waiting waiting={gold.filter((model) => model.proposal !== null)} />
      <section aria-label={t('page.bronzeToSilver')} className="flex min-w-0 flex-col gap-sm">
        <div className="flex flex-wrap items-center justify-between gap-md">
          <h2 className="text-label font-semibold">{t('page.bronzeToSilver')}</h2>
          <Batch companyId={props.companyId} run={data.lastRun} />
        </div>
        {silver.length === 0 ? (
          <p className="text-text-2">{t('noTreated')}</p>
        ) : (
          <ListTable label={t('page.bronzeToSilver')}>
            {silver.map((table) => (
              <SilverRow
                key={table.id}
                table={table}
                readsFrom={sqlNameOf(
                  'bronze',
                  copied.find((one) => one.id === table.id)?.name ?? table.name,
                )}
              />
            ))}
          </ListTable>
        )}
      </section>
      {gold.length > 0 && (
        <section aria-label={t('page.silverToGold')} className="flex min-w-0 flex-col gap-sm">
          <h2 className="text-label font-semibold">{t('page.silverToGold')}</h2>
          <ListTable label={t('page.silverToGold')}>
            {gold.map((model) => (
              <GoldRow key={model.id} model={model} tables={data.tables} />
            ))}
          </ListTable>
        </section>
      )}
    </>
  )
}

/** Tratamentos: the place of the Transformar block, with the waiting proposals and both lists. */
export function Treatments({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('treatment')
  const may = useMay()
  // The Hub reads the treatments to who may propose one (`readTreatment`).
  const allowed = may.proposeTreatment
  const treated = useTreatedTables(companyId, allowed)
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      <PageHeader
        title={t('page.title')}
        description={<p className="max-w-message text-text-2">{t('page.lead')}</p>}
        actions={may.proposeTreatment ? <NewTreatment companyId={companyId} /> : undefined}
      />
      {!allowed && <p className="font-medium">{t('noAccess')}</p>}
      {allowed && treated.isPending && <Skeleton className="h-24 w-full" />}
      {allowed && treated.isError && (
        <ReadFailure text={t('readFailed')} onRetry={() => void treated.refetch()} />
      )}
      {allowed && treated.data?.lake === 'OUTDATED' && (
        <p className="font-medium">{t('outdatedLake')}</p>
      )}
      {allowed && treated.data !== undefined && treated.data.lake !== 'OUTDATED' && (
        <Lists companyId={companyId} data={treated.data} />
      )}
    </div>
  )
}
