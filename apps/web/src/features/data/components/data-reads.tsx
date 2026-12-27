import type { CompanyId, DataReadEntry, DataReadFilters, PersonId } from '@conexus/contracts'
import { DataReadAgent, DataReadResult } from '@conexus/contracts'
import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import type { TFunction } from 'i18next'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Pager } from '../../../components/pager.tsx'
import { SidePanel } from '../../../components/side-panel.tsx'
import { Empty } from '../../../components/states.tsx'
import { Button, buttonVariants, textLink } from '../../../components/ui/button.tsx'
import { Drawer, DrawerContent, DrawerTrigger } from '../../../components/ui/drawer.tsx'
import { ChoiceSelect } from '../../../components/ui/select.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { cn } from '../../../lib/cn.ts'
import { count } from '../../../lib/dates.ts'
import { useIsBelowWide, useIsMobile } from '../../../lib/use-mobile.ts'
import { dataReadsQuery } from '../api/queries.ts'
import type { ReadNames } from '../utils/read-sentences.ts'
import {
  agentOf,
  agentWord,
  filtersLabel,
  placeOf,
  resultName,
  resultWord,
  whatOf,
  whenOf,
} from '../utils/read-sentences.ts'
import { ExportReads } from './export-reads.tsx'
import { ReadDetail, readTitle } from './read-detail.tsx'

const route = getRouteApi('/_app/$company/settings/data-reads')

/** What a filter's menu shows for no filter; the select holds no empty value. */
const ANY = '*'
const SEPARATOR = ' · '
const SPACE = ' '

type Choice = { value: string; label: string }

/** The people, the tables and the names the page reads from their owners. */
export type DataReadsLists = Readonly<{
  people: readonly { id: PersonId; name: string }[]
  tables: readonly string[]
  names: ReadNames
  viewer: PersonId
}>

function columns(t: TFunction<'data'>) {
  return [
    { name: t('columns.when'), width: 'lg:w-36' },
    { name: t('columns.who'), leavesOnPhone: true, width: 'lg:w-40' },
    { name: t('columns.agent'), leavesOnPhone: true, width: 'lg:w-44' },
    { name: t('columns.what'), leavesOnPhone: true },
    { name: t('columns.result'), leavesOnPhone: true, width: 'lg:w-36' },
    { name: t('columns.rows'), leavesOnPhone: true, width: 'lg:w-20' },
  ] as const
}

function filtersOf(search: ReturnType<typeof route.useSearch>): DataReadFilters {
  const { person, agent, table, outcome } = search
  return { person, agent, table, outcome }
}

/** The four filters, each in the address; changing one goes back to the first page (web W18). */
function Filters({ lists, filters }: { lists: DataReadsLists; filters: DataReadFilters }) {
  const { t } = useTranslation('data')
  const navigate = route.useNavigate()
  function set(name: keyof DataReadFilters, value: string | null) {
    const next = value === null || value === ANY ? undefined : value
    void navigate({ search: (old) => ({ ...old, [name]: next, page: undefined, read: undefined }) })
  }
  function all(label: string, items: Choice[]) {
    return [{ value: ANY, label }, ...items]
  }
  const menus = [
    {
      name: 'person' as const,
      label: t('filters.person'),
      items: all(
        t('reads.every'),
        lists.people.map(({ id, name }) => ({ value: id, label: name })),
      ),
    },
    {
      name: 'agent' as const,
      label: t('filters.agent'),
      items: all(
        t('reads.everyone'),
        DataReadAgent.options.map((agent) => ({ value: agent, label: agentWord(agent) })),
      ),
    },
    {
      name: 'table' as const,
      label: t('filters.table'),
      items: all(
        t('reads.every'),
        lists.tables.map((table) => ({ value: table, label: table })),
      ),
    },
    {
      name: 'outcome' as const,
      label: t('filters.result'),
      items: all(
        t('reads.everyone'),
        DataReadResult.options.map((result) => ({ value: result, label: resultName(result) })),
      ),
    },
  ]
  return menus.map((menu) => (
    <div key={menu.name} className="flex min-w-0 flex-col gap-xs">
      <span aria-hidden="true" className="text-label text-text-2">
        {menu.label}
      </span>
      <ChoiceSelect
        label={menu.label}
        value={filters[menu.name] ?? ANY}
        items={menu.items}
        onValueChange={(value) => set(menu.name, value)}
        className="w-full md:w-44"
      />
    </div>
  ))
}

function onCount(filters: DataReadFilters): number {
  return Object.values(filters).filter((value) => value !== undefined).length
}

/** A phone keeps the filters in a sheet from below, opened from "Filtros (n)". */
function PhoneFilters(props: { lists: DataReadsLists; filters: DataReadFilters }) {
  const { t } = useTranslation('data')
  const [open, setOpen] = useState(false)
  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger render={<Button />}>{filtersLabel(onCount(props.filters))}</DrawerTrigger>
      <DrawerContent title={t('filters.title')}>
        <div className="flex flex-col gap-md pb-md">
          <Filters {...props} />
          <ClearFilters />
          <Button variant="primary" onClick={() => setOpen(false)}>
            {t('reads.sheet')}
          </Button>
        </div>
      </DrawerContent>
    </Drawer>
  )
}

const NO_FILTERS = { person: undefined, agent: undefined, table: undefined, outcome: undefined }

/** Every filter off, back to the first page; `inRow` sits level with the filters' fields. */
function ClearFilters({ inRow = false }: { inRow?: boolean }) {
  const { t } = useTranslation('data')
  return (
    <Link
      className={cn(
        buttonVariants({ variant: 'ghost', size: 'sm' }),
        inRow ? 'self-center' : 'self-start',
      )}
      to="."
      search={(old) => ({ ...old, ...NO_FILTERS, page: undefined, read: undefined })}
    >
      {t('reads.clear')}
    </Link>
  )
}

/** The row's own cells: on a phone two lines in one cell, "quando · quem · agente" over "o que · resultado · linhas". */
function ReadRow(props: { read: DataReadEntry; names: ReadNames; phone: boolean; now: Date }) {
  const { read, names, phone, now } = props
  const when = (
    <Link to="." search={(old) => ({ ...old, read: read.id })} className={textLink}>
      {whenOf(read.at, now)}
    </Link>
  )
  const agent = agentOf(read)
  const place = read.project === null ? null : placeOf(read.project)
  const rows = read.rows === null ? '–' : count(read.rows)
  const result = <span title={read.outcome}>{resultWord(read.outcome)}</span>
  const what = <span className="font-mono wrap-anywhere">{whatOf(read, names)}</span>
  // One row for both shapes: the link stays the same element when the open read narrows the list,
  // so focus has somewhere to come back to.
  return (
    <TableRow>
      <TableCell className={phone ? 'whitespace-normal px-sm' : 'px-sm'}>
        <span className="flex min-w-0 flex-col gap-xs">
          <span className="wrap-anywhere">
            {when}
            {phone && (
              <>
                {SEPARATOR}
                {read.person.name}
                {SEPARATOR}
                {agent}
                {place && (
                  <span className="text-text-2">
                    {SPACE}
                    {place}
                  </span>
                )}
              </>
            )}
          </span>
          {phone && (
            <span className="wrap-anywhere text-label text-text-2">
              {what}
              {SEPARATOR}
              {result}
              {SEPARATOR}
              {rows}
            </span>
          )}
        </span>
      </TableCell>
      {!phone && (
        <>
          <TableCell className="truncate px-sm">{read.person.name}</TableCell>
          <TableCell className="whitespace-normal px-sm">
            <span className="flex min-w-0 flex-col">
              <span className="wrap-anywhere">{agent}</span>
              {place && <span className="wrap-anywhere text-label text-text-2">{place}</span>}
            </span>
          </TableCell>
          <TableCell className="whitespace-normal px-sm">{what}</TableCell>
          <TableCell className="px-sm">{result}</TableCell>
          <TableCell className="px-sm text-right tabular-nums">{rows}</TableCell>
        </>
      )}
    </TableRow>
  )
}

/** The read the address opens (`?read=`), among the page's; one gone from it is not found. */
function OpenRead(props: {
  reads: readonly DataReadEntry[]
  companyId: CompanyId
  lists: DataReadsLists
  now: Date
}) {
  const { t } = useTranslation('data')
  const { read: id } = route.useSearch()
  const navigate = route.useNavigate()
  const read = props.reads.find((one) => one.id === id)
  const title = read === undefined ? t('reads.notFound') : readTitle(t, read, props.now)
  return (
    <SidePanel
      open={id !== undefined}
      title={title}
      heading={title}
      takesFocus
      onClose={() => void navigate({ search: (old) => ({ ...old, read: undefined }) })}
    >
      {read !== undefined && <ReadDetail read={read} names={props.lists.names} />}
    </SidePanel>
  )
}

/**
 * Configurações, **Registro de dados** (`p4-04` to `p4-06`): the company's reads newest first, 50
 * a page, the filters in the address, a read opened in a panel and **Exportar**. Only an owner or
 * an administrator reaches it (founder, D1 (a)).
 */
export function DataReads({ lists }: { lists: DataReadsLists }) {
  const { t } = useTranslation('data')
  const { companyId } = route.useRouteContext()
  const search = route.useSearch()
  const filters = filtersOf(search)
  const { data } = useSuspenseQuery(dataReadsQuery(companyId, filters, search.page))
  const phone = useIsMobile()
  const narrow = useIsBelowWide()
  const now = new Date()
  const filtered = onCount(filters) > 0
  // Below `xl`, or with the open read in a column beside it, the list says each read in two lines.
  const compact = narrow || search.read !== undefined
  return (
    <div className="flex min-w-0 items-stretch gap-lg">
      <section className="flex min-w-0 flex-1 flex-col gap-lg">
        <div className="flex flex-wrap items-end justify-between gap-md">
          <div className="flex min-w-0 flex-wrap items-end gap-md">
            {phone ? (
              <PhoneFilters lists={lists} filters={filters} />
            ) : (
              <>
                <Filters lists={lists} filters={filters} />
                {/* With rows on the screen; the empty state has its own (founder, "3. A"). */}
                {filtered && data.reads.length > 0 && <ClearFilters inRow />}
              </>
            )}
          </div>
          <ExportReads
            companyId={companyId}
            filters={filters}
            names={lists.names}
            disabled={data.reads.length === 0}
          />
        </div>
        {data.reads.length === 0 ? (
          <div className="flex flex-col items-start gap-sm">
            <Empty>{filtered ? t('reads.emptyFiltered') : t('reads.empty')}</Empty>
            {filtered ? <ClearFilters /> : <p className="text-text-2">{t('reads.emptyMore')}</p>}
          </div>
        ) : (
          <FramedTable
            aria-label={t('reads.label')}
            columns={compact ? [{ name: t('columns.when') }] : columns(t)}
            showHeader={!compact}
          >
            <TableBody>
              {data.reads.map((read) => (
                <ReadRow key={read.id} read={read} names={lists.names} phone={compact} now={now} />
              ))}
            </TableBody>
          </FramedTable>
        )}
        <Pager next={data.next} param="page" page={search.page} list={t('reads.label')} />
      </section>
      <OpenRead reads={data.reads} companyId={companyId} lists={lists} now={now} />
    </div>
  )
}

/** The page while it loads: the frame stays, and the rows are skeletons (web W17). */
export function DataReadsPending() {
  const { t } = useTranslation('data')
  return (
    <div role="status" aria-label={t('reads.loading')} className="flex flex-col gap-md">
      <Skeleton className="h-9 w-2/3" />
      {['a', 'b', 'c', 'd', 'e'].map((row) => (
        <Skeleton key={row} className="h-10 w-full" />
      ))}
    </div>
  )
}
