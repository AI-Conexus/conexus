import type { CompanyId, CompanyNickname, DataRun } from '@conexus/contracts'
import { countedAs } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeftIcon, ClockIcon, ListFilterIcon } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { SearchField } from '../../../components/search-field.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Button, buttonVariants } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../components/ui/table.tsx'
import { ToggleGroup, ToggleGroupItem } from '../../../components/ui/toggle-group.tsx'
import { cn } from '../../../lib/cn.ts'
import { clockOf, count } from '../../../lib/dates.ts'
import { useMay } from '../../connectors/utils/may.ts'
import { dataRunsQuery } from '../api/queries.ts'
import {
  durationMs,
  durationText,
  idOf,
  pillOf,
  searchedOf,
  startOf,
} from '../utils/run-sentences.ts'
import type { RunsSearch } from '../utils/search.ts'
import { HourStrip } from './hour-strip.tsx'
import { RunDetail } from './run-detail.tsx'
import { RunName } from './run-name.tsx'
import { RunState } from './run-state.tsx'

const companyRoute = getRouteApi('/_app/$company')

const STATUSES = ['all', 'failed', 'ok'] as const
const KINDS = ['all', 'copy', 'treatment'] as const

function counts(runs: readonly DataRun[]) {
  return {
    all: runs.length,
    failed: runs.filter((run) => countedAs(run) === 'failed').length,
    ok: runs.filter((run) => countedAs(run) === 'ok').length,
  }
}

function matches(run: DataRun, search: RunsSearch): boolean {
  if (search.status !== undefined && countedAs(run) !== search.status) return false
  if (search.kind !== undefined && run.kind !== search.kind) return false
  const typed = search.q?.trim().toLocaleLowerCase() ?? ''
  return typed === '' || searchedOf(run).toLocaleLowerCase().includes(typed)
}

function Filters(props: {
  runs: readonly DataRun[]
  search: RunsSearch
  onChange: (next: Partial<RunsSearch>) => void
}) {
  const { t } = useTranslation('runs')
  const [open, setOpen] = useState(false)
  const { search, onChange } = props
  const byStatus = counts(
    props.runs.filter((run) => matches(run, { ...search, status: undefined })),
  )
  const chosen = (search.status ? 1 : 0) + (search.kind ? 1 : 0)
  return (
    <div className="flex flex-col gap-sm lg:flex-row lg:flex-wrap lg:items-center">
      <Button className="self-start lg:hidden" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ListFilterIcon aria-hidden="true" />
        {chosen === 0 ? t('filters.open') : t('filters.openCount', { count: chosen })}
      </Button>
      <div className={cn('flex flex-col gap-sm lg:contents', !open && 'max-lg:hidden')}>
        <ToggleGroup
          aria-label={t('filters.status')}
          className="w-fit max-w-full flex-wrap"
          value={[search.status ?? 'all']}
          onValueChange={(value) =>
            onChange({ status: value[0] === 'failed' || value[0] === 'ok' ? value[0] : undefined })
          }
        >
          {STATUSES.map((status) => (
            <ToggleGroupItem key={status} value={status} className="flex-none whitespace-nowrap">
              {t(`filters.${status}`)} <span className="pl-xs">{count(byStatus[status])}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <ToggleGroup
          aria-label={t('filters.kind')}
          className="w-fit max-w-full flex-wrap"
          value={[search.kind ?? 'all']}
          onValueChange={(value) =>
            onChange({
              kind: value[0] === 'copy' || value[0] === 'treatment' ? value[0] : undefined,
            })
          }
        >
          {KINDS.map((kind) => (
            <ToggleGroupItem key={kind} value={kind} className="flex-none whitespace-nowrap">
              {t(`kinds.${kind}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <span className="inline-flex items-center gap-xs rounded-pill bg-surface-3 px-md py-xs text-label text-text-2">
          <ClockIcon aria-hidden="true" className="size-3.5" />
          {t('filters.today')}
        </span>
      </div>
      <div className="min-w-0 lg:ml-auto lg:min-w-48 lg:max-w-60 lg:flex-1">
        <SearchField
          label={t('filters.search')}
          value={search.q ?? ''}
          onChange={(q) => onChange({ q: q === '' ? undefined : q })}
        />
      </div>
    </div>
  )
}

/** One part of the list, "Precisa de você" or "O resto de hoje": a table of runs. */
function RunsTable(props: {
  companyId: CompanyId
  company: CompanyNickname
  title: string
  tone?: 'danger'
  runs: readonly DataRun[]
  search: RunsSearch
  shown: string | undefined
  /** The longest run of the day, which fills the duration bar. */
  longest: number
}) {
  const { t } = useTranslation('runs')
  if (props.runs.length === 0) return null
  return (
    <section aria-label={props.title} className="flex flex-col">
      <h2
        className={cn(
          'px-md pt-md text-label font-semibold',
          props.tone === 'danger' && 'text-danger-text',
        )}
      >
        {props.title}
      </h2>
      <Table aria-label={props.title}>
        <TableHeader className={props.tone === 'danger' ? 'sr-only' : undefined}>
          <TableRow>
            <TableHead className="w-36">{t('columns.state')}</TableHead>
            <TableHead>{t('columns.what')}</TableHead>
            <TableHead className="w-20">{t('columns.start')}</TableHead>
            <TableHead className="w-36 max-sm:hidden">{t('columns.duration')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {props.runs.map((run) => {
            const id = idOf(run)
            const pill = pillOf(run)
            const selected = props.shown === id
            return (
              <TableRow
                key={id}
                data-state={selected ? 'selected' : undefined}
                className="relative"
              >
                <TableCell>
                  <RunState pill={pill} />
                </TableCell>
                <TableCell className="max-w-0 w-full">
                  <Link
                    from="/$company/data/runs"
                    to="/$company/data/runs"
                    search={{ ...props.search, run: id }}
                    replace
                    aria-current={selected ? 'true' : undefined}
                    data-run={id}
                    className="after:absolute after:inset-0"
                  >
                    <RunName companyId={props.companyId} run={run} />
                  </Link>
                </TableCell>
                <TableCell>{clockOf(startOf(run))}</TableCell>
                <TableCell className="max-sm:hidden">
                  <span className="flex items-center justify-end gap-sm tabular-nums">
                    <progress
                      aria-hidden="true"
                      max={props.longest}
                      value={durationMs(run)}
                      className="h-1 w-12 shrink-0 appearance-none overflow-hidden rounded-pill bg-surface-3 [&::-webkit-progress-bar]:bg-surface-3 [&::-webkit-progress-value]:bg-text-2"
                    />
                    {durationText(run)}
                  </span>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </section>
  )
}

/**
 * No run to show. Who manages the copies sees every run, so for them nothing ran yet, and a system
 * linked in Integrações is what starts it. Anyone else sees only the runs of what they read, and is
 * told only that, with nothing of what else ran (card #2472).
 */
function Nothing({ company }: { company: CompanyNickname }) {
  const { t } = useTranslation('runs')
  const may = useMay()
  if (!may.manageCopies) {
    return (
      <div className="flex flex-col items-center gap-md px-lg py-xl text-center">
        <p className="font-medium">{t('empty.yours.title')}</p>
        <p className="max-w-message text-text-2">{t('empty.yours.text')}</p>
      </div>
    )
  }
  return (
    <div className="flex flex-col items-center gap-md px-lg py-xl text-center">
      <p className="font-medium">{t('empty.title')}</p>
      <p className="max-w-message text-text-2">{t('empty.text')}</p>
      <Link
        from="/$company"
        to="/$company/data/sources"
        search={{ view: 'connectors' }}
        params={{ company }}
        className={buttonVariants()}
      >
        {t('empty.action')}
      </Link>
    </div>
  )
}

function Listed(props: {
  companyId: CompanyId
  company: CompanyNickname
  runs: readonly DataRun[]
  search: RunsSearch
}) {
  const { t } = useTranslation('runs')
  const { companyId, company, runs, search } = props
  const found = runs.filter((run) => matches(run, search))
  const failed = found.filter((run) => countedAs(run) === 'failed')
  const rest = found.filter((run) => countedAs(run) !== 'failed')
  const picked = runs.find((run) => idOf(run) === search.run)
  // With none picked the wide screen opens the first failure, or else the newest run; a phone lists.
  const shown = picked ?? failed[0] ?? rest[0]
  const shownId = shown === undefined ? undefined : idOf(shown)
  const longest = Math.max(1, ...runs.map((run) => durationMs(run)))
  // Under 1280 "Voltar" leaves with the run's detail, so the focus goes to the row that opened it.
  const list = useRef<HTMLDivElement>(null)
  const back = useRef<string>(undefined)
  useLayoutEffect(() => {
    if (search.run !== undefined || back.current === undefined) return
    const rows = list.current?.querySelectorAll<HTMLElement>('[data-run]') ?? []
    Array.from(rows)
      .find((row) => row.dataset.run === back.current)
      ?.focus()
    back.current = undefined
  }, [search.run])
  return (
    <div className="flex min-h-0 flex-1">
      <div
        ref={list}
        className={cn('min-w-0 flex-1 xl:overflow-y-auto', picked && 'max-xl:hidden')}
      >
        <RunsTable
          {...{ companyId, company, search, shown: shownId, longest }}
          title={t('needsYou')}
          tone="danger"
          runs={failed}
        />
        <RunsTable
          {...{ companyId, company, search, shown: shownId, longest }}
          title={t('rest')}
          runs={rest}
        />
        {found.length === 0 && <p className="p-md text-text-2">{t('noneFound')}</p>}
      </div>
      {shown !== undefined && (
        <aside
          aria-label={t('detail.label')}
          className={cn(
            'min-w-0 shrink-0 bg-surface-3 p-lg xl:w-110 xl:overflow-y-auto',
            picked ? 'max-xl:flex-1' : 'max-xl:hidden',
          )}
        >
          <Link
            from="/$company/data/runs"
            to="/$company/data/runs"
            search={{ ...search, run: undefined }}
            replace
            onClick={() => {
              back.current = shownId
            }}
            className={cn(buttonVariants({ variant: 'ghost' }), 'mb-md self-start xl:hidden')}
          >
            <ArrowLeftIcon aria-hidden="true" />
            {t('detail.back')}
          </Link>
          <RunDetail key={shownId} companyId={companyId} company={company} run={shown} />
        </aside>
      )}
    </div>
  )
}

/** Execuções: everything that ran today, the failures on top, one run open beside the list. */
export function Runs({ companyId, search }: { companyId: CompanyId; search: RunsSearch }) {
  const { t } = useTranslation('runs')
  const { company } = companyRoute.useParams()
  const navigate = useNavigate({ from: '/$company/data/runs' })
  const read = useQuery(dataRunsQuery(companyId))
  const runs = read.data?.runs ?? []
  const failed = counts(runs).failed
  const picked = runs.some((run) => idOf(run) === search.run)
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto xl:overflow-hidden">
      <div
        className={cn(
          'flex flex-col gap-sm px-lg pb-md',
          runs.length > 0 ? 'pt-lg md:px-xl' : 'pt-xl md:px-2xl',
          picked && 'max-xl:hidden',
        )}
      >
        <PageHeader
          title={t('title')}
          description={
            read.data === undefined || runs.length === 0 ? undefined : (
              <p className="text-text-2">
                {t('intro', { count: runs.length })}
                {failed > 0 && (
                  <span className="ml-xs text-danger-text">
                    {t('introFailed', { count: failed })}
                  </span>
                )}
              </p>
            )
          }
        />
        {read.data !== undefined && runs.length > 0 && (
          <>
            <HourStrip hours={read.data.hours} />
            <Filters
              runs={runs}
              search={search}
              onChange={(next) =>
                void navigate({
                  search: (now) => ({ ...now, ...next, run: undefined }),
                  replace: true,
                })
              }
            />
          </>
        )}
      </div>
      {read.isPending && (
        <div
          className="flex flex-col gap-md px-lg md:px-xl"
          role="status"
          aria-label={t('loading')}
        >
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      )}
      {read.isError && (
        <div className="px-lg md:px-xl">
          <ReadFailure text={t('failed')} onRetry={() => void read.refetch()} />
        </div>
      )}
      {read.data !== undefined &&
        (runs.length === 0 ? (
          <Nothing company={company} />
        ) : (
          <Listed companyId={companyId} company={company} runs={runs} search={search} />
        ))}
    </div>
  )
}
