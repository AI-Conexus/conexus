import type { CompanyId, TreatedTable, TreatedTables } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useLocation } from '@tanstack/react-router'
import { ArrowRightIcon, SquareFunctionIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { LayerGlyph } from '../../../components/layer-glyph.tsx'
import { ListPage } from '../../../components/object-page.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { nameLink } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { cn } from '../../../lib/cn.ts'
import { clockOf } from '../../../lib/dates.ts'
import { lastText, lastTone } from '../../../lib/freshness.ts'
import { sqlNameOf } from '../../../lib/lake-folders.ts'
import { useIsMobile } from '../../../lib/use-mobile.ts'
import { copiedTablesQuery, isOpen, useTreatedTables } from '../api/queries.ts'
import { useMay } from '../utils/may.ts'
import { runTopText } from '../utils/run-sentences.ts'
import { NewTreatment } from './new-treatment.tsx'
import { ProposalBand } from './proposal-band.tsx'
import { RunBar } from './run-bar.tsx'

const companyRoute = getRouteApi('/_app/$company')
const LIST = ', '
const NONE = '—'
type Silver = Extract<TreatedTable, { layer: 'silver' }>
type Gold = Extract<TreatedTable, { layer: 'gold' }>

/** The proposals waiting for the yes, at the top, each a band that opens it. */
function Waiting(props: { waiting: readonly Gold[] }) {
  const { t } = useTranslation('treatment')
  if (props.waiting.length === 0) return null
  return (
    <section aria-label={t('page.waitsApproval')} className="flex min-w-0 flex-col gap-sm">
      {props.waiting.map((model) =>
        model.proposal === null ? null : (
          <ProposalBand key={model.id} name={model.name} proposal={model.proposal} />
        ),
      )}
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

// On a phone at 200% zoom the two columns left give up padding and let the waiting badge wrap, so
// the list scrolls down only (design V18).
const NARROWEST =
  'max-[15rem]:[&_:is(th,td)]:px-xs max-[15rem]:[&_[data-slot=badge]]:h-auto max-[15rem]:[&_[data-slot=badge]]:whitespace-normal'

/** A list of treatments in its frame; on a phone "Lê de" and "Última" leave for the line under the name, on a desktop they wrap. */
function ListTable(props: { label: string; children: ReactNode }) {
  const { t } = useTranslation('treatment')
  const columns = [
    { name: t('page.columnTreatment'), width: 'lg:w-44 xl:w-auto' },
    { name: t('page.columnReadsFrom'), leavesOnPhone: true },
    { name: t('page.columnVersion'), width: 'lg:w-36' },
    {
      name: t('page.columnLast'),
      width: 'lg:w-36 xl:w-64',
      leavesOnPhone: true,
      align: 'right' as const,
    },
  ]
  return (
    <FramedTable aria-label={props.label} columns={columns} showHeader className={NARROWEST}>
      <TableBody>{props.children}</TableBody>
    </FramedTable>
  )
}

const LAST_TONES = {
  success: 'text-success-text',
  warning: 'text-warning-text',
  danger: 'text-danger-text',
  neutral: 'text-text-2',
} as const

type Last = Readonly<{ text: string; tone: keyof typeof LAST_TONES }>

function lastOf(table: TreatedTable): Last {
  const run = { kind: table.layer, lastRun: table.lastRun, lastBuiltAt: table.lastBuiltAt }
  return { text: lastText(run), tone: lastTone(run) }
}

/**
 * One treatment in a list: its name, what it reads, its version and its last run. The row the
 * address's hash names is marked, as a Prata table's Abrir o tratamento opens it.
 */
function ListRow(props: {
  id?: string
  name: ReactNode
  reads: ReactNode
  version: ReactNode
  last: Last
}) {
  const phone = useIsMobile()
  const here = useLocation({ select: (location) => location.hash }) === props.id
  // On the chosen line's darker ground the state is said in ink, which stays readable there.
  const last = (
    <span className={here ? undefined : LAST_TONES[props.last.tone]}>{props.last.text}</span>
  )
  return (
    <TableRow
      id={props.id}
      aria-current={here ? 'true' : undefined}
      data-state={here ? 'selected' : undefined}
    >
      <TableCell className={cn(phone && 'whitespace-normal')}>
        <span className="flex items-center gap-sm">
          <SquareFunctionIcon aria-hidden="true" className="size-4 shrink-0 text-text-2" />
          <span className="min-w-0">{props.name}</span>
        </span>
        {phone && (
          <span className="flex flex-col gap-xs text-label wrap-anywhere">
            {props.reads}
            {last}
          </span>
        )}
      </TableCell>
      {!phone && <TableCell className="whitespace-normal wrap-anywhere">{props.reads}</TableCell>}
      <TableCell>{props.version}</TableCell>
      {/* Última says a held or failed run in a whole sentence: it wraps in its column. */}
      {!phone && (
        <TableCell className="whitespace-normal text-right">
          <span className="tabular-nums">{last}</span>
        </TableCell>
      )}
    </TableRow>
  )
}

const NAME = `${nameLink} block font-mono text-fact wrap-anywhere`

function SilverRow(props: { table: Silver; readsFrom: string }) {
  const { table } = props
  const { company } = companyRoute.useParams()
  return (
    <ListRow
      id={table.name}
      name={
        <Link
          from="/$company"
          to="/$company/data/$layer/$table"
          params={{ company, layer: 'silver', table: table.name }}
          className={NAME}
        >
          {table.name}
        </Link>
      }
      reads={<span className="font-mono text-fact">{props.readsFrom}</span>}
      version={NONE}
      last={lastOf(table)}
    />
  )
}

function GoldRow(props: { model: Gold }) {
  const { t } = useTranslation('treatment')
  const { company } = companyRoute.useParams()
  const { model } = props
  const shown = model.active ?? model.proposal
  return (
    <ListRow
      name={
        <Link
          from="/$company"
          to="/$company/data/treatments/$name"
          params={{ company, name: model.name }}
          className={NAME}
        >
          {model.name}
        </Link>
      }
      reads={
        shown === null || shown.inputs.length === 0 ? (
          t('nothingRead')
        ) : (
          <span className="font-mono text-fact text-text-2">
            {shown.inputs.map((input) => sqlNameOf(input.layer, input.table)).join(LIST)}
          </span>
        )
      }
      version={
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
      }
      last={lastOf(model)}
    />
  )
}

/** The layers a list's title draws, "○ Bronze → ◐ Prata". */
const GLYPHS = {
  arrow: (
    <ArrowRightIcon
      aria-hidden="true"
      className="mx-xs inline size-4 align-text-bottom text-text-2"
    />
  ),
  bronze: <LayerGlyph layer="bronze" />,
  silver: <LayerGlyph layer="silver" />,
  gold: <LayerGlyph layer="gold" />,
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
          <h2 aria-label={t('page.bronzeToSilver')} className="text-label font-semibold">
            <Trans t={t} i18nKey="page.bronzeToSilverTitle" components={GLYPHS} />
          </h2>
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
          <h2 aria-label={t('page.silverToGold')} className="text-label font-semibold">
            <Trans t={t} i18nKey="page.silverToGoldTitle" components={GLYPHS} />
          </h2>
          <ListTable label={t('page.silverToGold')}>
            {gold.map((model) => (
              <GoldRow key={model.id} model={model} />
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
    <ListPage
      header={{
        title: t('page.title'),
        description: <p className="max-w-message text-text-2">{t('page.lead')}</p>,
        actions: may.proposeTreatment ? <NewTreatment companyId={companyId} /> : undefined,
      }}
    >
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
    </ListPage>
  )
}
